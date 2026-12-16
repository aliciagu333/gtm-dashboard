/**
 * The erasure log as a list (D623): read it, and replay it on a database restored from an older
 * backup so people erased since (by a data request or the 12-month purge) are removed again.
 * The log holds hashed identifiers only. Built on BP-23's erase and keep-store modules.
 */
import type { Db } from "../db/open";
import { writeOnce } from "../db/write";
import { erasePersonRows, findPerson, peopleByIdentifierHash, personIdentifierHash } from "../rights/erase";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { emailHash, domainHash, normalizeEmail } from "../suppression/hash";
import { emailDomain } from "../research/domain";
import { nowMs } from "../clock";
import { deleteFiles, sweepOrphanFiles, type PrivateFiles } from "../meetings/private-files";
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

/**
 * Erase one person now (BP-30 seam on BP-23's erasure, D631): suppress their address, remove their
 * rows (recordings, consents and rehearsals of their meetings included), log the hashed identifier,
 * then delete their private recording files from this device. A data request (rights/dsr.ts) adds
 * the keep store, Drive and the fresh backup around the same step.
 */
export async function erasePerson(
  db: Db,
  ctx: ActionContext,
  a: { personId: string; nowMs?: number },
  deps: { files?: PrivateFiles } = {},
): Promise<ActionResult<{ erased: boolean }>> {
  const person = await findPerson(db.raw, a.personId);
  if (!person) return { ok: false, code: "invalid", message: "That person was not found." };
  const identifier = await personIdentifierHash(db.raw, person);
  const fileKeys: string[] = [];
  const at = a.nowMs ?? nowMs();
  const r = await runAction(db, ctx, {
    name: "person_erased",
    idempotencyId: `person.erase:${ctx.ws}:${a.personId}`,
    subject: identifier,
    run: async (tx) => {
      if (person.email?.trim()) {
        const e = await emailHash(tx, person.email);
        const d = await domainHash(tx, emailDomain(person.email) ?? normalizeEmail(person.email).split("@")[1]);
        await tx.query("insert into suppression_global (email_hash, domain_hash, reason) values ($1, $2, 'dnc_manual') on conflict do nothing", [e, d]);
      }
      await erasePersonRows(tx, person, { fileKeys });
      await tx.query(
        "insert into erasure_log (identifier_hash, requested_at, completed_at) values ($1, to_timestamp($2 / 1000.0), to_timestamp($2 / 1000.0)) on conflict (identifier_hash) do nothing",
        [identifier, at],
      );
      return { erased: true };
    },
  });
  if (r.ok) await deleteFiles(deps.files, fileKeys);
  return r;
}

/**
 * The on-device step of deleting the workspace (BP-30, D631): every private recording file goes,
 * with its rows. BP-23's deleteWorkspace (rights/delete-workspace.ts) runs it before it drops the
 * database; the founder has already typed the confirmation there.
 */
export async function deleteWorkspaceFiles(
  db: Db,
  ctx: ActionContext,
  a: { confirm: string },
  deps: { files?: PrivateFiles } = {},
): Promise<ActionResult<{ removed: number }>> {
  if (a.confirm !== "delete") return { ok: false, code: "invalid", message: "Type delete to confirm." };
  const keys = (await db.query<{ k: string }>("select file_key as k from meeting_recordings where workspace_id = $1", [ctx.ws])).rows.map((x) => x.k);
  const r = await runAction(db, ctx, {
    name: "workspace.delete_recordings",
    idempotencyId: `workspace.delete_recordings:${ctx.ws}:${globalThis.crypto.randomUUID()}`,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("delete from meeting_recordings where workspace_id = $1", [ctx.ws]);
      await tx.query("delete from call_consents where workspace_id = $1", [ctx.ws]);
      await tx.query("delete from rehearsal_sessions where workspace_id = $1", [ctx.ws]);
      return { removed: keys.length };
    },
  });
  if (r.ok) {
    await deleteFiles(deps.files, keys);
    await sweepOrphanFiles(db, deps.files);
  }
  return r;
}
