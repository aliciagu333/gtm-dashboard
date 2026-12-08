/**
 * 12-month retention purge (F-S9-08, GC-G4, D623), run at app open by the leader tab after overdue
 * work is re-evaluated. Due = first collected over 12 months ago and no human reply, meeting or
 * open deal in the last 12 months. The first-collected clock is never reset (a database trigger
 * refuses moving it). For each batch of at most 200, in one transaction: queued steps are
 * cancelled with the reason "data retention", then BP-23's per-person erasure removes the person
 * and the hashed identifier goes into erasure_log. Suppression, hard-bounce hashes and the
 * pseudonymised audit log are kept. Each batch is complete on its own, so a stopped purge resumes
 * at the next open, and a second run finds nothing to do.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { writeOnce } from "../db/write";
import { reevaluateOverdue } from "../jobs/queue";
import { columnsOf, erasePersonRows, findPerson, personIdentifierHash } from "../rights/erase";
import { deleteFiles, sweepOrphanFiles, type PrivateFiles } from "../meetings/private-files";
import { appendDriveErasures, isoOfMs, openKeepStore, readPepper, type KeptErasure } from "../rights/keep-store";
import { dropOlderBackups } from "../rights/dsr";
import type { DriveTransport } from "../backup/drive";
import type { KvBackend } from "../ai/keystore";

export const RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
export const PURGE_BATCH = 200;
export const RETENTION_REASON = "data retention";
const LAST_PURGE_KEY = "retention.last_purge";
const CLOSED_DEAL_STAGES = ["won", "lost", "closed_won", "closed_lost"];

export interface PurgeResult {
  order: ["overdue_sends", "cancel_steps", "erase"];
  removed: number;
  cancelled: { stepId: string; reason: string }[];
  batches: number;
}

type Q = Pick<PgClient, "query">;

async function duePeople(tx: Q, ws: string, cutoffMs: number, limit: number): Promise<string[]> {
  const cols = await columnsOf(tx);
  const has = (t: string, ...c: string[]) => cols.has(t) && c.every((x) => cols.get(t)!.has(x));
  const keep: string[] = [];
  if (has("replies", "person_id", "received_at")) {
    const human = has("replies", "is_auto_reply") ? "and not r.is_auto_reply" : "";
    keep.push(`exists (select 1 from replies r where r.person_id = p.id and r.received_at >= to_timestamp($2 / 1000.0) ${human})`);
  }
  if (has("meetings", "account_id", "starts_at")) {
    const viaPeople = has("meetings", "people") ? "or p.id = any(m.people)" : "";
    keep.push(`exists (select 1 from meetings m where (m.account_id = p.account_id ${viaPeople}) and m.starts_at >= to_timestamp($2 / 1000.0))`);
  }
  if (has("deals", "account_id", "stage")) {
    keep.push(`exists (select 1 from deals d where d.account_id = p.account_id and d.stage <> all($4::text[]))`);
  }
  const notEngaged = keep.length ? `and not (${keep.join(" or ")})` : "";
  const usesDeals = notEngaged.includes("$4");
  const r = await tx.query<{ id: string }>(
    `select p.id from people p
      where p.workspace_id = $1 and p.first_collected_at < to_timestamp($2 / 1000.0) ${notEngaged}
      order by p.first_collected_at, p.id limit $3`,
    usesDeals ? [ws, cutoffMs, limit, CLOSED_DEAL_STAGES] : [ws, cutoffMs, limit],
  );
  return r.rows.map((x) => x.id);
}

async function cancelSteps(tx: Q, personIds: string[]): Promise<string[]> {
  const cols = await columnsOf(tx);
  if (!cols.get("sequence_steps")?.has("person_id")) return [];
  const reasonCol = cols.get("sequence_steps")!.has("cancel_reason") ? ", cancel_reason = $2" : "";
  const r = await tx.query<{ id: string }>(
    `update sequence_steps set status = 'cancelled'${reasonCol}
      where person_id = any($1::uuid[]) and status in ('scheduled','approved','queued')
      returning id`,
    reasonCol ? [personIds, RETENTION_REASON] : [personIds],
  );
  return r.rows.map((x) => x.id).sort();
}

export async function runRetentionPurge(db: Db, a: { ws: string; nowMs: number; zone?: string }, deps: { files?: PrivateFiles } = {}): Promise<PurgeResult> {
  const fileKeys: string[] = [];
  // 1. Overdue work is re-evaluated first, so nothing due fires for a person about to go.
  await reevaluateOverdue(db, { nowMs: a.nowMs, zone: a.zone ?? "UTC" });
  const cutoff = a.nowMs - RETENTION_MS;
  const cancelled: { stepId: string; reason: string }[] = [];
  let removed = 0;
  let batches = 0;
  for (;;) {
    const ids = await duePeople(db.raw, a.ws, cutoff, PURGE_BATCH);
    if (ids.length === 0) break;
    const r = await writeOnce(db.raw, `retention.purge:${a.ws}:${a.nowMs}:${batches}:${ids[0]}`, async (tx) => {
      // 2. Queued steps are cancelled before anyone is erased.
      const steps = await cancelSteps(tx, ids);
      // 3. Erase, and keep only the hashed identifier.
      let n = 0;
      for (const id of ids) {
        const p = await findPerson(tx, id);
        if (!p) continue;
        const hash = await personIdentifierHash(tx, p);
        await erasePersonRows(tx, p, { fileKeys });
        await tx.query(
          "insert into erasure_log (identifier_hash, requested_at, completed_at) values ($1, to_timestamp($2 / 1000.0), to_timestamp($2 / 1000.0)) on conflict (identifier_hash) do nothing",
          [hash, a.nowMs],
        );
        n++;
      }
      await tx.query("select audit_append($1, 'system', null, 'retention.purge', null, $2::jsonb)", [a.ws, JSON.stringify({ removed: n, cancelled: steps.length })]);
      return { steps, n };
    });
    batches++;
    if (!r.applied || !r.result) break;
    removed += r.result.n;
    for (const s of r.result.steps) cancelled.push({ stepId: s, reason: RETENTION_REASON });
  }
  // Their recordings and transcripts leave the device too (D631).
  await deleteFiles(deps.files, fileKeys);
  if (removed > 0) await sweepOrphanFiles(db, deps.files);
  // Only a purge that removed someone is recorded ("Your data" shows it), so a quiet open writes nothing.
  if (removed > 0) await db.writeInfra(`retention.last:${a.ws}:${a.nowMs}:${crypto.randomUUID()}`, (tx) =>
    tx.query(
      "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
      [`${LAST_PURGE_KEY}:${a.ws}`, JSON.stringify({ atMs: a.nowMs, removed })],
    ),
  );
  return { order: ["overdue_sends", "cancel_steps", "erase"], removed, cancelled, batches };
}

export async function lastPurge(db: Pick<Db, "query">, a: { ws: string }): Promise<{ atMs: number; removed: number } | null> {
  const r = await db.query<{ value: { atMs: number; removed: number } }>("select value from settings_local where name = $1", [`${LAST_PURGE_KEY}:${a.ws}`]);
  const v = r.rows[0]?.value;
  return v && typeof v.atMs === "number" ? { atMs: v.atMs, removed: Number(v.removed) || 0 } : null;
}

/**
 * After a purge removed people: the erasures go to the device keep store and Drive's erasure file
 * (so an older restore replays them), then a fresh verified backup is taken and every older Drive
 * backup is deleted. Drive problems leave the rest for the next open; the database is already clean.
 */
export async function keepAfterPurge(
  db: Db,
  o: { ws: string; nowMs: number; keep: KvBackend; drive: DriveTransport | null; backup: { takeAndVerify(): Promise<{ verified: boolean; fileId: string | null }> } | null },
): Promise<{ backupsDropped: number }> {
  const at = await isoOfMs(db.raw, o.nowMs);
  const r = await db.query<{ hash: string }>(
    "select identifier_hash as hash from erasure_log where completed_at = to_timestamp($1 / 1000.0)",
    [o.nowMs],
  );
  const entries: KeptErasure[] = r.rows.map((x) => ({ hash: x.hash, requestedAt: at, completedAt: at }));
  if (entries.length === 0) return { backupsDropped: 0 };
  const store = openKeepStore(o.keep);
  await store.addErasures(entries);
  const pepper = await readPepper(db.raw);
  if (pepper) await store.setPepper(pepper);
  if (!o.drive || !o.backup) return { backupsDropped: 0 };
  try {
    await appendDriveErasures(o.drive, entries);
    const fresh = await o.backup.takeAndVerify();
    if (!fresh.verified) return { backupsDropped: 0 };
    return { backupsDropped: await dropOlderBackups(db, o.drive, fresh.fileId, `retention.drop:${o.ws}:${o.nowMs}`) };
  } catch {
    return { backupsDropped: 0 };
  }
}
