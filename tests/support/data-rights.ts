// BP-23 test support (tests-ahead draft): a person seeded in every table that can hold them, a
// named in-memory Google Drive appDataFolder (with versions and failure switches), a recent /
// stale Google sign-in, a minimal store-only .zip reader with its own CRC-32, and a scan of every
// text column for a person's name, email and domain.
//
// The seeds write the DATA_MODEL §3b–§3e tables that BP-05a … BP-17 create, by DATA_MODEL names.
// A builder may widen them to the exact columns (D145), never an assertion.
import type { Db } from "./db";
import type { DriveTransport } from "../../src/lib/backup/drive";
import { seedSequence, FOUNDER_EMAIL, approverCtx } from "./approval";

export { FOUNDER_EMAIL, approverCtx };
export const DAY = 86_400_000;
export const T0 = Date.parse("2026-12-14T16:00:00Z");

/** The person every erasure test removes: tokens unique enough to scan for. */
export const ERASE = {
  name: "Mirela Okonkwo-Vance",
  email: "mirela.ov@quillmere.example.com",
  domain: "quillmere.example.com",
  marker: "QUILLMERE-ONBOARDING-7731",
};

export interface Everywhere {
  ws: string;
  accountId: string;
  personId: string;
  sequenceId: string;
  stepIds: string[];
  runId: string;
  replyId: string;
}

/**
 * ERASE in people, message bodies, a claim about them, a reply and its body, a meeting and its
 * kit, the local run log (agent_runs.person_ids), a send and an event.
 */
export async function seedPersonEverywhere(db: Db): Promise<Everywhere> {
  const s = await seedSequence(db, { domain: ERASE.domain, personName: ERASE.name, title: "VP Customer Success" });
  await db.query("update people set email = $2 where id = $1", [s.personId, ERASE.email]);
  await db.query("update message_bodies set body = body || $2 where step_id = any($1::uuid[])", [s.stepIds, `\n\nHi ${ERASE.name.split(" ")[0]}, ${ERASE.marker}`]);
  const src = (
    await db.query<{ id: string }>("insert into sources (workspace_id, url, host, fetched_at, outcome, provenance, snapshot_text, content_hash) values ($1, $2, $3, now(), 'ok', 'search', $4, 'seed-erase') returning id",
      [s.ws, `https://${ERASE.domain}/team`, ERASE.domain, `Our team. ${ERASE.name} (${ERASE.email}) leads customer success. Priya Raman runs support.`],
    )
  ).rows[0].id;
  await db.query(
    "insert into evidence_claims (workspace_id, subject, field, claim_text, quote, source_id, stated_or_inferred) values ($1, $2, 'person_name', $3, $4, $5, 'stated')",
    [s.ws, ERASE.domain, `${ERASE.name} leads customer success`, `${ERASE.name}, VP Customer Success, joined in March to lead onboarding`, src],
  );
  const replyId = (
    await db.query<{ id: string }>(`insert into replies (workspace_id, person_id, account_id, step_id, gmail_message_id, thread_id, from_address, received_at, intent, status)
       values ($1, $2, $3, $4, 'g-erase-1', 't-erase-1', $5, now(), 'interested', 'needs_owner') returning id`,
      [s.ws, s.personId, s.accountId, s.stepIds[0], ERASE.email],
    )
  ).rows[0].id;
  await db.query("insert into reply_bodies (workspace_id, reply_id, body_text) values ($1, $2, $3)", [s.ws, replyId, `Thanks — ${ERASE.name} here, ${ERASE.marker}`]);
  const meetingId = (
    await db.query<{ id: string }>(
      "insert into meetings (workspace_id, account_id, people, starts_at, booking_source, external_id, status) values ($1, $2, $3::uuid[], now() + interval '2 days', 'manual', 'ext-erase-1', 'booked') returning id",
      [s.ws, s.accountId, [s.personId]],
    )
  ).rows[0].id;
  await db.query("insert into meeting_kits (workspace_id, meeting_id, stage, kind, company_stage, kit_version, content) values ($1, $2, 'discovery', 'discovery', 'seed', 1, $3::jsonb)", [
    s.ws,
    meetingId,
    JSON.stringify({ attendees: [{ name: ERASE.name, email: ERASE.email }], notes: ERASE.marker }),
  ]);
  const runId = (
    await db.query<{ id: string }>(
      "insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, person_ids, request_id, status) values ($1, 'writer', 't-erase', 'm', 'p', $2::jsonb, 'r-erase', 'ok') returning id",
      [s.ws, JSON.stringify([s.personId])],
    )
  ).rows[0].id;
  await db.query("insert into events (workspace_id, type, account_id, person_id, actor_kind, payload, source) values ($1, 'reply', $2, $3, 'system', '{}'::jsonb, 'seed')", [
    s.ws,
    s.accountId,
    s.personId,
  ]);
  return { ws: s.ws, accountId: s.accountId, personId: s.personId, sequenceId: s.sequenceId, stepIds: s.stepIds, runId, replyId };
}

/** Every (table, column) holding text or json in the public schema. */
export async function textColumns(db: Db): Promise<Array<{ table: string; column: string }>> {
  const r = await db.query<{ table_name: string; column_name: string }>(
    `select table_name, column_name from information_schema.columns
      where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
      order by table_name, column_name`,
  );
  return r.rows.map((x) => ({ table: x.table_name, column: x.column_name }));
}

/** "table.column" for every text cell that contains any of the needles (case-insensitive). */
export async function scanForPerson(db: Db, needles: string[] = [ERASE.name, ERASE.email, ERASE.marker]): Promise<string[]> {
  const hits: string[] = [];
  for (const { table, column } of await textColumns(db)) {
    for (const n of needles) {
      const q = await db.query<{ n: number }>(`select count(*)::int as n from "${table}" where "${column}"::text ilike $1`, [`%${n}%`]);
      if (q.rows[0].n > 0) hits.push(`${table}.${column}: ${n}`);
    }
  }
  return hits;
}

export const count = async (db: Db, sql: string, params: unknown[] = []) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) x`, params)).rows[0].n;

// ---- Google Drive appDataFolder fake (named files, versions, failure switches) ----

export interface NamedDrive {
  transport: DriveTransport;
  files: Map<string, { name: string; bytes: Uint8Array }>;
  calls: string[];
  /** When set, every request fails with this HTTP-like error. */
  failWith: { code: number } | null;
  /** When set, the request number N (1-based, counted from when set) and after fail. */
  failAfter: number | null;
  put(name: string, text: string): string;
  names(): string[];
  text(name: string): string | null;
}

export function namedDrive(): NamedDrive {
  const files = new Map<string, { name: string; bytes: Uint8Array }>();
  const calls: string[] = [];
  let seq = 0;
  let served = 0;
  let armed: number | null = null;
  const d: NamedDrive = {
    files,
    calls,
    failWith: null,
    failAfter: null,
    put(name, text) {
      const id = `drv_${++seq}`;
      files.set(id, { name, bytes: new TextEncoder().encode(text) });
      return id;
    },
    names: () => [...files.values()].map((f) => f.name).sort(),
    text(name) {
      const f = [...files.values()].find((x) => x.name === name);
      return f ? new TextDecoder().decode(f.bytes) : null;
    },
    transport: (req: Record<string, unknown>) => {
      const op = req.op as string;
      calls.push(op);
      // failAfter counts from when it was set, as documented (earlier writes, such as a
      // suppression keep-file update, do not use up its budget).
      if (d.failAfter !== armed) {
        armed = d.failAfter;
        served = 0;
      }
      served++;
      if (d.failWith) return { error: { code: d.failWith.code, message: "fail" } };
      if (d.failAfter !== null && served >= d.failAfter) return { error: { code: 503, message: "backend error" } };
      if (op === "files.create") {
        const id = `drv_${++seq}`;
        files.set(id, { name: req.name as string, bytes: req.bytes as Uint8Array });
        return { id, name: req.name, parents: ["appDataFolder"] };
      }
      if (op === "files.update") {
        const f = files.get(req.fileId as string);
        if (!f) return { error: { code: 404, message: "not found" } };
        files.set(req.fileId as string, { name: f.name, bytes: req.bytes as Uint8Array });
        return { id: req.fileId };
      }
      if (op === "files.get") {
        const f = files.get(req.fileId as string);
        return f ? { data: f.bytes } : { error: { code: 404, message: "not found" } };
      }
      if (op === "files.list") return { files: [...files.entries()].map(([id, f]) => ({ id, name: f.name })), incompleteSearch: false };
      if (op === "files.delete") {
        files.delete(req.fileId as string);
        return {};
      }
      return { error: { code: 400, message: "unknown op" } };
    },
  };
  return d;
}

// ---- step-up (SEC-45) ----

/** A Google sign-in that happened `agoMs` before `nowMs` (what `recentSignIn` reads). */
export const signedInAgo = (agoMs: number, nowMs = T0) => ({ signedInAtMs: nowMs - agoMs, nowMs });
export const FRESH = signedInAgo(60_000);
export const STALE = signedInAgo(6 * 60_000);

// ---- a store-only .zip reader with its own CRC-32 (independent of the product's writer) ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Reads a store-only (method 0) zip by its central directory; checks every CRC and size. */
export function readZip(bytes: Uint8Array): Map<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("no end-of-central-directory record");
  const entries = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let e = 0; e < entries; e++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error(`bad central header at ${p}`);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(`${name}: not stored`);
    if (dv.getUint32(local, true) !== 0x04034b50) throw new Error(`${name}: bad local header`);
    const lName = dv.getUint16(local + 26, true);
    const lExtra = dv.getUint16(local + 28, true);
    const data = bytes.subarray(local + 30 + lName + lExtra, local + 30 + lName + lExtra + size);
    if (data.length !== size) throw new Error(`${name}: truncated`);
    if (crc32(data) !== crc) throw new Error(`${name}: CRC mismatch`);
    out.set(name, new TextDecoder().decode(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** A file sink like File System Access's writable stream: records each write's size. */
export function memorySink() {
  const chunks: Uint8Array[] = [];
  return {
    chunks,
    async write(b: Uint8Array) {
      chunks.push(b.slice());
    },
    async close() {},
    bytes(): Uint8Array {
      const n = chunks.reduce((a, c) => a + c.length, 0);
      const out = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) {
        out.set(c, o);
        o += c.length;
      }
      return out;
    },
  };
}
