/**
 * The erasure log as a list (D623): read it, and replay it on a database restored from an older
 * backup so people erased since (by a data request or the 12-month purge) are removed again.
 * The log holds hashed identifiers only. Built on BP-23's erase and keep-store modules.
 */
import type { Db } from "../db/open";
import { writeOnce } from "../db/write";
import { erasePersonRows, peopleByIdentifierHash } from "../rights/erase";
import { isoSql, type KeptErasure } from "../rights/keep-store";

export async function readErasureLog(db: Pick<Db, "query">, _a: { ws: string }): Promise<KeptErasure[]> {
  const r = await db.query<{ hash: string; requested: string; completed: string | null }>(
    `select identifier_hash as hash, ${isoSql("requested_at")} as requested,
            case when completed_at is null then null else ${isoSql("completed_at")} end as completed
       from erasure_log order by requested_at, identifier_hash`,
  );
  return r.rows.map((x) => ({ hash: x.hash, requestedAt: x.requested, completedAt: x.completed ?? "" }));
}

/** Records every entry (once) and erases anyone in the database who matches one. */
export async function replayErasureLog(db: Db, a: { ws: string; entries: KeptErasure[] }): Promise<{ replayed: number }> {
  const entries = a.entries.filter((e) => typeof e.hash === "string" && e.hash.length >= 3 && !e.hash.includes("@"));
  if (entries.length === 0) return { replayed: 0 };
  const r = await writeOnce(db.raw, `erasure.replay:${a.ws}:${globalThis.crypto.randomUUID()}`, async (tx) => {
    for (const e of entries) {
      await tx.query(
        "insert into erasure_log (identifier_hash, requested_at, completed_at) values ($1, coalesce(nullif($2, '')::timestamptz, now()), nullif($3, '')::timestamptz) on conflict (identifier_hash) do nothing",
        [e.hash, e.requestedAt ?? "", e.completedAt ?? ""],
      );
    }
    let replayed = 0;
    for (const p of await peopleByIdentifierHash(tx, new Set(entries.map((e) => e.hash)))) {
      await erasePersonRows(tx, p);
      await tx.query("select audit_append($1, 'system', null, 'person_erased', $2, $3::jsonb)", [p.workspace_id, p.id, JSON.stringify({ replay: true })]);
      replayed++;
    }
    return replayed;
  });
  return { replayed: r.result ?? 0 };
}
