/**
 * The keep store (D560, D561): the few things that outlive a workspace deletion and a restore.
 * Two homes, both outside the restorable database:
 *   - on this device, its own small browser store (a KvBackend: its own IndexedDB database, never
 *     in a backup);
 *   - in Drive's appDataFolder, BP-13's add-only suppression file and its sibling erasure file.
 * They hold only hashes, reasons, dates and the pepper (so a new database hashes the same way),
 * never an address or a name. applyKeepOnOpen merges both into the database and replays every
 * erasure before any screen reads people (DB-98, DB-101).
 */
import type { KvBackend } from "../ai/keystore";
import type { DriveTransport } from "../backup/drive";
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { listDriveFiles, readDriveJson, writeDriveJson, type DriveEntry } from "./drive-files";
import { hasFounderWork } from "../recovery/founder-work";
import { erasePersonRows, peopleByIdentifierHash } from "./erase";

/** BP-13's add-only Drive suppression file (reused, D561) and its sibling erasure file. */
export const SUPPRESSION_FILE_NAME = "gtm-suppression.json";
export const ERASURE_FILE_NAME = "gtm-erasure.json";
export const KEEP_FILE_NAMES: readonly string[] = [SUPPRESSION_FILE_NAME, ERASURE_FILE_NAME];

export interface KeptSuppression {
  emailHash: string | null;
  domainHash: string;
  reason: string;
  at: string;
  /** Set only when it was hashed with another pepper than the rest of its home (two histories, D275). */
  pepper?: string;
}
export interface KeptErasure {
  hash: string;
  requestedAt: string;
  completedAt: string;
  pepper?: string;
}
export interface KeepContents {
  suppression: KeptSuppression[];
  erasures: KeptErasure[];
  pepper: string | null;
  deleting: { startedAtMs: number } | null;
}

interface SuppressionFile {
  v: 1;
  pepper: string | null;
  entries: KeptSuppression[];
}
interface ErasureFile {
  v: 1;
  entries: KeptErasure[];
}

const K = { suppression: "keep.suppression", erasures: "keep.erasures", pepper: "keep.pepper", deleting: "keep.deleting" } as const;
const HEX64 = /^[0-9a-f]{64}$/;

const pepperField = (x: Record<string, unknown>) => (typeof x.pepper === "string" && HEX64.test(x.pepper) ? { pepper: x.pepper } : {});
function cleanSuppression(xs: unknown): KeptSuppression[] {
  if (!Array.isArray(xs)) return [];
  return xs
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x.domainHash === "string" && HEX64.test(x.domainHash) && (x.emailHash == null || HEX64.test(String(x.emailHash))))
    .map((x) => ({ emailHash: (x.emailHash as string | null) ?? null, domainHash: x.domainHash as string, reason: String(x.reason ?? "import"), at: String(x.at ?? ""), ...pepperField(x) }));
}
function cleanErasures(xs: unknown): KeptErasure[] {
  if (!Array.isArray(xs)) return [];
  return xs
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x.hash === "string" && HEX64.test(x.hash))
    .map((x) => ({ hash: x.hash as string, requestedAt: String(x.requestedAt ?? ""), completedAt: String(x.completedAt ?? ""), ...pepperField(x) }));
}
const suppressionKey = (s: KeptSuppression) => `${s.emailHash ?? ""}|${s.domainHash}`;
function unionBy<T>(a: T[], b: T[], key: (x: T) => string): T[] {
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((x) => !seen.has(key(x)) && (seen.add(key(x)), true))];
}

/** Entries as they go into a home: marked with their pepper when it isn't the home's own. */
function marked<T extends { pepper?: string }>(xs: T[], own: string | null, home: string | null): T[] {
  return own && own !== home ? xs.map((x) => ({ ...x, pepper: x.pepper ?? own })) : xs;
}

export function openKeepStore(backend: KvBackend) {
  /** The home takes the pepper of its first hashes and keeps it; later ones from another history are marked. */
  const homePepper = async (own: string | null): Promise<string | null> => {
    const home = (await backend.get(K.pepper)) as string | null;
    const used = cleanSuppression(await backend.get(K.suppression)).length + cleanErasures(await backend.get(K.erasures)).length > 0;
    if (home && used) return home;
    if (own && HEX64.test(own)) await backend.set(K.pepper, own);
    return own ?? home;
  };
  return {
    async read(): Promise<KeepContents> {
      const deleting = (await backend.get(K.deleting)) as { startedAtMs?: number } | null;
      const pepper = (await backend.get(K.pepper)) as string | null;
      return {
        suppression: cleanSuppression(await backend.get(K.suppression)),
        erasures: cleanErasures(await backend.get(K.erasures)),
        pepper: typeof pepper === "string" && HEX64.test(pepper) ? pepper : null,
        deleting: deleting && typeof deleting.startedAtMs === "number" ? { startedAtMs: deleting.startedAtMs } : null,
      };
    },
    /** So the next database here hashes the same way. A home with hashes keeps its own. */
    async rememberPepper(pepper: string): Promise<void> {
      await homePepper(pepper);
    },
    /** `pepper`: the one these hashes were made with. */
    async addSuppression(xs: KeptSuppression[], pepper: string | null): Promise<void> {
      if (xs.length === 0) return;
      const home = await homePepper(pepper);
      const cur = cleanSuppression(await backend.get(K.suppression));
      await backend.set(K.suppression, unionBy(cur, cleanSuppression(marked(xs, pepper, home)), suppressionKey));
    },
    async addErasures(xs: KeptErasure[], pepper: string | null): Promise<void> {
      if (xs.length === 0) return;
      const home = await homePepper(pepper);
      const cur = cleanErasures(await backend.get(K.erasures));
      await backend.set(K.erasures, unionBy(cur, cleanErasures(marked(xs, pepper, home)), (e) => e.hash));
    },
    async setDeleting(v: { startedAtMs: number } | null): Promise<void> {
      if (v) await backend.set(K.deleting, v);
      else await backend.del(K.deleting);
    },
  };
}
export type KeepStore = ReturnType<typeof openKeepStore>;

// ---- the Drive files (add-only: a write merges with what is there, never removes) ----

export async function readDriveKeep(drive: DriveTransport, files?: DriveEntry[]): Promise<{ suppression: KeptSuppression[]; erasures: KeptErasure[]; pepper: string | null }> {
  const list = files ?? (await listDriveFiles(drive));
  const s = await readDriveJson<Partial<SuppressionFile>>(drive, SUPPRESSION_FILE_NAME, list);
  const e = await readDriveJson<Partial<ErasureFile>>(drive, ERASURE_FILE_NAME, list);
  const pepper = typeof s?.pepper === "string" && HEX64.test(s.pepper) ? s.pepper : null;
  return { suppression: cleanSuppression(s?.entries), erasures: cleanErasures(e?.entries), pepper };
}

export async function appendDriveSuppression(drive: DriveTransport, add: KeptSuppression[], pepper: string | null, files?: DriveEntry[]): Promise<void> {
  const list = files ?? (await listDriveFiles(drive));
  const cur = await readDriveJson<Partial<SuppressionFile>>(drive, SUPPRESSION_FILE_NAME, list);
  const keptPepper = typeof cur?.pepper === "string" && HEX64.test(cur.pepper) ? cur.pepper : null;
  const entries = cleanSuppression(cur?.entries);
  // The file keeps the pepper of the hashes already in it (D275): relabelling it would void them all.
  const home = keptPepper && entries.length > 0 ? keptPepper : (pepper ?? keptPepper);
  const body: SuppressionFile = { v: 1, pepper: home, entries: unionBy(entries, cleanSuppression(marked(add, pepper, home)), suppressionKey) };
  await writeDriveJson(drive, SUPPRESSION_FILE_NAME, body, list);
}

export async function appendDriveErasures(drive: DriveTransport, add: KeptErasure[], pepper: string | null, files?: DriveEntry[]): Promise<void> {
  const list = files ?? (await listDriveFiles(drive));
  const cur = await readDriveJson<Partial<ErasureFile>>(drive, ERASURE_FILE_NAME, list);
  await writeDriveJson(drive, ERASURE_FILE_NAME, { v: 1, entries: unionBy(cleanErasures(cur?.entries), cleanErasures(marked(add, pepper, null)), (e) => e.hash) }, list);
}

// ---- reading the database's own kept facts ----

/** SQL for a timestamptz column as an ISO-8601 UTC string (no Date parsing in the app, CC-25). */
export const isoSql = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export async function isoOfMs(db: Pick<PgClient, "query">, ms: number): Promise<string> {
  const r = await db.query<{ t: string }>(`select ${isoSql("to_timestamp($1::double precision / 1000)")} as t`, [ms]);
  return r.rows[0].t;
}

export async function readPepper(db: Pick<PgClient, "query">): Promise<string | null> {
  const r = await db.query<{ p: string }>("select pepper as p from founder_pepper where id");
  return r.rows[0]?.p ?? null;
}

export async function suppressionRows(db: Pick<PgClient, "query">): Promise<KeptSuppression[]> {
  const r = await db.query<{ e: string | null; d: string; reason: string; at: string }>(
    `select email_hash as e, domain_hash as d, reason, ${isoSql("first_seen_at")} as at from suppression_global order by first_seen_at, id`,
  );
  return r.rows.map((x) => ({ emailHash: x.e, domainHash: x.d, reason: x.reason, at: x.at }));
}

export async function erasuresOf(db: Pick<PgClient, "query">): Promise<KeptErasure[]> {
  const r = await db.query<{ h: string; req: string; done: string | null }>(
    `select identifier_hash as h, ${isoSql("requested_at")} as req, ${isoSql("completed_at")} as done from erasure_log`,
  );
  return r.rows.map((x) => ({ hash: x.h, requestedAt: x.req, completedAt: x.done ?? "" }));
}

/**
 * Copies the database's do-not-email list, erasure log and pepper into the device keep store. With
 * no hash there is nothing to keep, and a new browser's own random pepper must not be: it would
 * stop the hashes in Drive from matching (DB-101, D275). Hashes of another pepper are marked.
 */
export async function keepOptOuts(db: Pick<PgClient, "query">, backend: KvBackend): Promise<void> {
  const suppression = await suppressionRows(db);
  const erasures = await erasuresOf(db);
  if (suppression.length === 0 && erasures.length === 0) return;
  const keep = openKeepStore(backend);
  const pepper = await readPepper(db);
  await keep.addSuppression(suppression, pepper);
  await keep.addErasures(erasures, pepper);
}

/** Adds kept hashes to the database (never changes or removes one). Returns the opt-outs added. */
export async function insertKept(tx: Pick<PgClient, "query">, k: { suppression: KeptSuppression[]; erasures: KeptErasure[] }): Promise<number> {
  let merged = 0;
  for (const s of k.suppression) {
    const r = await tx.query(
      "insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values ($1, $2, $3, coalesce($4::timestamptz, now())) on conflict do nothing",
      [s.emailHash, s.domainHash, KNOWN_REASONS.has(s.reason) ? s.reason : "import", s.at || null],
    );
    merged += (r as { affectedRows?: number }).affectedRows ?? 0;
  }
  for (const e of k.erasures) {
    await tx.query(
      "insert into erasure_log (identifier_hash, requested_at, completed_at) values ($1, coalesce($2::timestamptz, now()), $3::timestamptz) on conflict (identifier_hash) do nothing",
      [e.hash, e.requestedAt || null, e.completedAt || null],
    );
  }
  return merged;
}

// ---- the open path ----

/**
 * Merges the keep store and the Drive keep files into the database, then replays every erasure.
 * Drive is optional (offline, or not signed in yet): the device store alone still replays.
 * A database that holds no hash yet adopts the kept pepper first (D561), so kept hashes match.
 */
export async function applyKeepOnOpen(db: Db, o: { keep: KvBackend; drive: DriveTransport | null }): Promise<{ merged: number; replayed: number }> {
  const local = await openKeepStore(o.keep).read();
  let remote = { suppression: [] as KeptSuppression[], erasures: [] as KeptErasure[], pepper: null as string | null };
  if (o.drive) {
    try {
      remote = await readDriveKeep(o.drive);
    } catch {
      // Drive unreachable: the device store still applies; the next open merges Drive.
    }
  }
  // Hashes match only under the pepper they were made with, so they are applied by pepper; one home
  // never hides another (D275). A null pepper is a file from before peppers were kept.
  const groups = new Map<string | null, { suppression: KeptSuppression[]; erasures: KeptErasure[] }>();
  const group = (p: string | null) => groups.get(p) ?? groups.set(p, { suppression: [], erasures: [] }).get(p)!;
  for (const h of [local, remote]) {
    for (const x of h.suppression) group(x.pepper ?? h.pepper).suppression.push(x);
    for (const x of h.erasures) group(x.pepper ?? h.pepper).erasures.push(x);
  }
  const remoteHas = remote.suppression.length + remote.erasures.length > 0;
  const bare = groups.size === 0 ? (remote.pepper ?? local.pepper) : null;
  if (groups.size === 0 && !bare) return { merged: 0, replayed: 0 };

  // One guarded write (BR-3) keyed by what is being applied: the same keep contents apply once;
  // a restored database has no record of the key, so it replays again (D561).
  const key = `keep.apply:${fnv1a(JSON.stringify([bare, [...groups].map(([p, g]) => [p, g.suppression.map(suppressionKey), g.erasures.map((e) => e.hash)])]))}`;
  const out = await db.writeOnce(key, async (tx) => {
    let current = await readPepper(tx);
    if (!groups.has(current) && !groups.has(null)) {
      const empty = await tx.query<{ n: number }>(
        "select ((select count(*) from suppression_global) + (select count(*) from erasure_log))::int as n",
      );
      // A database with no hash takes the pepper of the ones in Drive. This device's own are from
      // whatever was open here before, so only a database with no work in it takes that one.
      const adopt = remoteHas && remote.pepper ? remote.pepper : (await hasFounderWork(tx)) ? null : (bare ?? local.pepper);
      if (adopt && empty.rows[0].n === 0) {
        await tx.query("select set_config('gtm.adopt_pepper', 'on', true)");
        await tx.query("update founder_pepper set pepper = $1 where id", [adopt]);
        await tx.query("select set_config('gtm.adopt_pepper', 'off', true)");
        current = adopt;
      }
    }
    // Hashes made with another pepper can never match here; they stay kept for the right database.
    const mine = [groups.get(current), groups.get(null)].filter((g) => g !== undefined);
    const erasures = unionBy(mine.flatMap((g) => g.erasures), [], (e) => e.hash);
    const merged = await insertKept(tx, { suppression: mine.flatMap((g) => g.suppression), erasures });
    let replayed = 0;
    const victims = await peopleByIdentifierHash(tx, new Set(erasures.map((e) => e.hash)));
    for (const p of victims) {
      await erasePersonRows(tx, p);
      await tx.query("select audit_append($1, 'system', null, 'person_erased', $2, $3::jsonb)", [p.workspace_id, p.id, JSON.stringify({ replay: true })]);
      replayed++;
    }
    return { merged, replayed };
  });
  return out.applied && out.result ? out.result : { merged: 0, replayed: 0 };
}

const KNOWN_REASONS = new Set(["unsubscribe_link", "reply_opt_out", "not_interested", "wrong_person", "hard_bounce", "complaint", "dnc_manual", "import"]);

/** Short, stable hash of a string (FNV-1a, 32-bit) for idempotency keys. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
