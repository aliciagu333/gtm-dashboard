/**
 * Per-person data requests (F-S9-05, DB-97, DB-98, SEC-45, D560, D564). The Owner logs a request
 * (due in 30 days). Completing an erasure, after a Google sign-in click in the last 5 minutes:
 *   1. erases the person in one action (every table, the run log; audit rows untouched, a
 *      `person_erased` row appended) and suppresses their address, so they are never contacted;
 *   2. writes the hashed identifier to erasure_log, the device keep store and Drive's erasure file;
 *   3. takes and verifies a fresh backup, and only then deletes every older Drive version.
 * If the fresh backup does not verify, the request stays In progress and no Drive version is deleted.
 */
import type { KvBackend } from "../ai/keystore";
import type { DriveTransport } from "../backup/drive";
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { recentSignIn, NEEDS_SIGN_IN_MESSAGE, type SignInMoment } from "../auth/step-up";
import { emailHash, domainHash, normalizeEmail } from "../suppression/hash";
import { emailDomain } from "../research/domain";
import { csvField } from "@/lib/ui/csv";
import { ZipWriter } from "./zip";
import { driveCall, DriveFileError } from "./drive-files";
import { appendDriveErasures, appendDriveSuppression, isoOfMs, isoSql, openKeepStore, readPepper, type KeptSuppression } from "./keep-store";
import { erasePersonRows, findPerson, peopleByIdentifierHash, personIdentifierHash, type PersonRow } from "./erase";
import { notifyIn } from "../notify/notify";

export const DSR_DUE_DAYS = 30;
const DAY_MS = 86_400_000;

export type DsrType = "export" | "delete";
export type DsrStatus = "open" | "in_progress" | "done";
export interface DsrRow {
  id: string;
  type: DsrType;
  status: DsrStatus;
  dueAtMs: number;
  doneAtMs: number | null;
  createdAtMs: number;
}

type NeedsSignIn = { ok: false; code: "needs_sign_in"; message: string };
const needsSignIn: NeedsSignIn = { ok: false, code: "needs_sign_in", message: NEEDS_SIGN_IN_MESSAGE };
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** The stored reference: the person's id when they are in the database, else their email's hash. */
async function personRefFor(db: Db, ws: string, input: { personId?: string; email?: string }): Promise<string | null> {
  if (input.personId && isUuid(input.personId)) {
    const p = await findPerson(db.raw, input.personId);
    if (p && p.workspace_id === ws) return p.id;
  }
  const email = input.email?.trim();
  if (!email) return null;
  const h = await emailHash(db.raw, email);
  const [match] = (await peopleByIdentifierHash(db.raw, new Set([h]))).filter((p) => p.workspace_id === ws);
  return match ? match.id : h;
}

export async function logDsr(
  db: Db,
  ctx: ActionContext,
  input: { personId?: string; email?: string; type: DsrType; idempotencyId: string; nowMs: number; note?: string },
): Promise<ActionResult<{ id: string; dueAtMs: number }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can log a data request." };
  if (input.type !== "export" && input.type !== "delete") return { ok: false, code: "invalid", message: "Pick export or delete." };
  const ref = await personRefFor(db, ctx.ws, input);
  if (!ref) return { ok: false, code: "invalid", message: "Pick the person, or type their email address." };
  const dueAtMs = input.nowMs + DSR_DUE_DAYS * DAY_MS;
  return runAction(db, ctx, {
    name: "dsr.log",
    idempotencyId: input.idempotencyId,
    input: { type: input.type },
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        "insert into dsr_requests (workspace_id, person_ref, type, logged_by, due_at, note, created_at) values ($1, $2, $3, 'owner', to_timestamp($4::double precision / 1000), $5, to_timestamp($6::double precision / 1000)) returning id",
        [ctx.ws, ref, input.type, dueAtMs, input.note?.slice(0, 500) ?? null, input.nowMs],
      );
      return { id: r.rows[0].id, dueAtMs };
    },
  });
}

export async function listDsr(db: Db, ws: string): Promise<DsrRow[]> {
  const r = await db.query<{ id: string; type: DsrType; status: DsrStatus; due: number; done: number | null; created: number }>(
    `select id, type, status, (extract(epoch from due_at) * 1000)::float8 as due,
            (extract(epoch from done_at) * 1000)::float8 as done, (extract(epoch from created_at) * 1000)::float8 as created
       from dsr_requests where workspace_id = $1 order by created_at, id`,
    [ws],
  );
  return r.rows.map((x) => ({
    id: x.id,
    type: x.type,
    status: x.status,
    dueAtMs: Math.round(Number(x.due)),
    doneAtMs: x.done === null ? null : Math.round(Number(x.done)),
    createdAtMs: Math.round(Number(x.created)),
  }));
}

async function setStatus(db: Db, ctx: ActionContext, id: string, status: DsrStatus, nowMs: number, key: string) {
  return runAction(db, ctx, {
    name: status === "done" ? "dsr.complete" : "dsr.start",
    idempotencyId: key,
    subject: id,
    run: async (tx) => {
      await tx.query(
        "update dsr_requests set status = $2, done_at = case when $2 = 'done' then to_timestamp($3::double precision / 1000) else null end where id = $1",
        [id, status, nowMs],
      );
      return { status };
    },
  });
}

export const ERASED_MESSAGE =
  "Erased from this workspace, its run log and your Drive backups. Copies of past emails in your own Gmail are yours to delete there.";
export const KEPT_SUPPRESSED_MESSAGE = "They stay on the do-not-email list, so they are never contacted again.";
export const KEPT_OPTED_OUT_MESSAGE = "They had opted out; that stays on the do-not-email list, so they are never contacted again.";
export const BACKUP_UNVERIFIED_MESSAGE = "In progress: the fresh backup could not be checked, so older backups were kept. Try again.";
export const DRIVE_LATER_MESSAGE = "In progress: Google Drive did not answer. Try again.";

export interface CompleteDeps {
  requestId: string;
  signIn: SignInMoment;
  drive: DriveTransport;
  keep: KvBackend;
  backup: { takeAndVerify(): Promise<{ verified: boolean; fileId: string | null }> };
  idempotencyId: string;
  nowMs: number;
}

export async function completeDsr(
  db: Db,
  ctx: ActionContext,
  o: CompleteDeps,
): Promise<ActionResult<{ status: DsrStatus; message: string }> | NeedsSignIn> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can complete a data request." };
  if (!recentSignIn(o.signIn)) return needsSignIn;
  const req = (
    await db.query<{ person_ref: string; type: DsrType; status: DsrStatus; requested: string }>(
      `select person_ref, type, status, ${isoSql("created_at")} as requested from dsr_requests where id = $1 and workspace_id = $2`,
      [o.requestId, ctx.ws],
    )
  ).rows[0];
  if (!req) return { ok: false, code: "invalid", message: "That request was not found." };
  if (req.status === "done") return { ok: true, applied: false, data: { status: "done", message: "Already done." } };
  if (req.type === "export") {
    const r = await setStatus(db, ctx, o.requestId, "done", o.nowMs, `${o.idempotencyId}:done`);
    return r.ok ? { ok: true, applied: r.applied, data: { status: "done", message: "Marked done. Send them the export file yourself." } } : r;
  }

  // 1. Erase and suppress, in one action (its audit row is `person_erased`, subject = request id).
  await setStatus(db, ctx, o.requestId, "in_progress", o.nowMs, `${o.idempotencyId}:start`);
  const person: PersonRow | null = isUuid(req.person_ref) ? await findPerson(db.raw, req.person_ref) : null;
  const identifier = person ? await personIdentifierHash(db.raw, person) : req.person_ref;
  let wasSuppressed = false;
  let kept: KeptSuppression | null = null;
  const erased = await runAction(db, ctx, {
    name: "person_erased",
    idempotencyId: `${o.idempotencyId}:erase`,
    subject: o.requestId,
    run: async (tx) => {
      if (person?.email?.trim()) {
        const e = await emailHash(tx, person.email);
        const d = await domainHash(tx, emailDomain(person.email) ?? normalizeEmail(person.email).split("@")[1]);
        const s = await tx.query<{ n: number }>("select count(*)::int as n from suppression_global where email_hash = $1", [e]);
        wasSuppressed = s.rows[0].n > 0;
        await tx.query("insert into suppression_global (email_hash, domain_hash, reason) values ($1, $2, 'dnc_manual') on conflict do nothing", [e, d]);
        const row = await tx.query<{ reason: string; at: string }>(`select reason, ${isoSql("first_seen_at")} as at from suppression_global where email_hash = $1`, [e]);
        kept = { emailHash: e, domainHash: d, reason: row.rows[0].reason, at: row.rows[0].at };
      }
      if (person) await erasePersonRows(tx, person);
      await tx.query(
        "insert into erasure_log (identifier_hash, requested_at, completed_at) values ($1, $2::timestamptz, to_timestamp($3::double precision / 1000)) on conflict (identifier_hash) do nothing",
        [identifier, req.requested, o.nowMs],
      );
      // SEC-35: an erasure is a security event; the in-app notice names no one (opaque request id only).
      await notifyIn(tx, { ws: ctx.ws, type: "person_erased", payload: { title: "A person's data was erased", subjectId: o.requestId, link: "/data" }, realtime: false });
      return { erased: Boolean(person) };
    },
  });
  if (!erased.ok) return erased;

  // 2. Keep the erasure (and the suppression) outside the restorable database.
  const store = openKeepStore(o.keep);
  const erasure = { hash: identifier, requestedAt: req.requested, completedAt: await isoOfMs(db.raw, o.nowMs) };
  await store.addErasures([erasure]);
  if (kept) await store.addSuppression([kept]);
  const pepper = await readPepper(db.raw);
  if (pepper) await store.setPepper(pepper);
  try {
    await appendDriveErasures(o.drive, [erasure]);
    if (kept) await appendDriveSuppression(o.drive, [kept], null);
  } catch (e) {
    if (e instanceof DriveFileError) return { ok: true, applied: true, data: { status: "in_progress", message: DRIVE_LATER_MESSAGE } };
    throw e;
  }

  // 3. A fresh verified backup first, then every older Drive version goes.
  const fresh = await o.backup.takeAndVerify();
  if (!fresh.verified) return { ok: true, applied: true, data: { status: "in_progress", message: BACKUP_UNVERIFIED_MESSAGE } };
  try {
    await dropOlderBackups(db, o.drive, fresh.fileId, o.idempotencyId);
  } catch (e) {
    if (e instanceof DriveFileError) return { ok: true, applied: true, data: { status: "in_progress", message: DRIVE_LATER_MESSAGE } };
    throw e;
  }

  const done = await setStatus(db, ctx, o.requestId, "done", o.nowMs, `${o.idempotencyId}:done`);
  if (!done.ok) return done;
  const message = [ERASED_MESSAGE, wasSuppressed ? KEPT_OPTED_OUT_MESSAGE : KEPT_SUPPRESSED_MESSAGE].join(" ");
  return { ok: true, applied: true, data: { status: "done", message } };
}

/** Deletes every Drive backup except `keepFileId` (a fresh verified one) and forgets its file id. */
export async function dropOlderBackups(db: Db, drive: DriveTransport, keepFileId: string | null, key: string): Promise<number> {
  const older = await db.query<{ id: string; f: string }>(
    "select backup_id as id, drive_file_id as f from backups where drive_file_id is not null and drive_file_id <> coalesce($1, '')",
    [keepFileId],
  );
  for (const b of older.rows) {
    try {
      await driveCall(drive, { op: "files.delete", fileId: b.f });
    } catch (e) {
      if (!(e instanceof DriveFileError && e.code === 404)) throw e;
    }
    await db.writeInfra(`${key}:drop-backup:${b.id}`, (tx) => tx.query("update backups set drive_file_id = null where backup_id = $1", [b.id]));
  }
  return older.rows.length;
}

// ---- per-person export ----

async function* csvRows(db: Db, sql: string, params: unknown[]): AsyncIterable<Uint8Array> {
  const r = await db.query<Record<string, unknown>>(sql, params);
  const enc = new TextEncoder();
  const cols = Object.keys(r.rows[0] ?? {});
  yield enc.encode(cols.map((c) => csvField(c)).join(",") + "\r\n");
  for (const row of r.rows) {
    yield enc.encode(cols.map((c) => csvField(row[c] === null || row[c] === undefined ? "" : typeof row[c] === "object" ? JSON.stringify(row[c]) : String(row[c]))).join(",") + "\r\n");
  }
}

/** One person's data, as a .zip of CSV files (nobody else's rows). */
export async function exportPerson(db: Db, o: { ws: string; personId: string; signIn: SignInMoment }): Promise<{ ok: true; bytes: Uint8Array } | NeedsSignIn | { ok: false; code: "not_found"; message: string }> {
  if (!recentSignIn(o.signIn)) return needsSignIn;
  const p = await findPerson(db.raw, o.personId);
  if (!p || p.workspace_id !== o.ws) return { ok: false, code: "not_found", message: "That person was not found." };
  const cols = await db.query<{ t: string; c: string }>("select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'");
  const has = (t: string, c: string) => cols.rows.some((x) => x.t === t && x.c === c);
  const parts: Array<[string, string, unknown[]]> = [["people", "select * from people where id = $1", [p.id]]];
  for (const t of [...new Set(cols.rows.filter((x) => x.c === "person_id" && x.t !== "events").map((x) => x.t))].sort()) {
    parts.push([t, `select * from ${t} where person_id = $1`, [p.id]]);
  }
  if (has("message_bodies", "step_id") && has("sequence_steps", "person_id")) {
    parts.push(["message_bodies", "select * from message_bodies where step_id in (select id from sequence_steps where person_id = $1)", [p.id]]);
  }
  if (has("reply_bodies", "reply_id") && has("replies", "person_id")) {
    parts.push(["reply_bodies", "select * from reply_bodies where reply_id in (select id from replies where person_id = $1)", [p.id]]);
  }
  if (has("meeting_kits", "meeting_id") && has("meetings", "people")) {
    parts.push(["meeting_kits", "select * from meeting_kits where meeting_id in (select id from meetings where $1::uuid = any(people))", [p.id]]);
  }
  // BP-25 (D580): their champion moves and the founder-imported rows that name them.
  const pname = p.name?.trim() ?? "";
  const pemail = p.email?.trim().toLowerCase() ?? "";
  if (has("champion_moves", "person_name")) {
    // Matched as erase_person matches them: by name, or by the hash of their email.
    const phash = pemail ? await emailHash(db.raw, pemail) : null;
    parts.push([
      "champion_moves",
      `select * from champion_moves where workspace_id = $1
         and (($2 <> '' and lower(btrim(person_name)) = lower($2)) or ($3::text is not null and person_email_hash = $3))`,
      [p.workspace_id, pname, phash],
    ]);
  }
  const rowName = pname.length >= 3 ? pname : "";
  if (has("sources", "provenance") && (rowName || pemail)) {
    parts.push([
      "founder_rows",
      `select * from sources where workspace_id = $1 and provenance = 'founder_input'
         and (($2 <> '' and position(lower($2) in lower(snapshot_text)) > 0) or ($3 <> '' and position($3 in lower(snapshot_text)) > 0))`,
      [p.workspace_id, rowName, pemail],
    ]);
  }
  const chunks: Uint8Array[] = [];
  const zip = new ZipWriter({ write: async (b) => void chunks.push(b.slice()), close: async () => {} });
  for (const [name, sql, params] of parts) await zip.addFile(`${name}.csv`, csvRows(db, sql, params));
  await zip.finish();
  const bytes = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  await runAction(db, { role: "owner", ws: o.ws }, {
    name: "export.person",
    idempotencyId: `export.person:${globalThis.crypto.randomUUID()}`,
    subject: p.id,
    run: async () => ({ files: parts.length }),
  });
  return { ok: true, bytes };
}
