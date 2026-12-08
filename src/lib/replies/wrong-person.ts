/**
 * Wrong person (GC-C4, GC-J4, D80, D101): the reply already stopped the account's steps; the
 * Owner gets one ask-for-owner draft. The contact goes on THIS workspace's do-not-contact list
 * (never the global suppression list) when that reply is sent, or 48 hours after the reply if no
 * answer was approved by then. An ask-for-owner reply approved before the 48 hours still sends
 * (it waits in approved/scheduled and is never cancelled by the deadline).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { emailHash } from "../suppression/hash";
import { notifyChanged } from "./store";

export const WRONG_PERSON_DNC_MS = 48 * 60 * 60 * 1000;
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Add the person to the workspace's do-not-contact list (idempotent). */
async function addToWorkspaceDnc(tx: Pick<PgClient, "query">, ws: string, personId: string): Promise<boolean> {
  const p = await tx.query<{ email: string | null }>("select email from people where id = $1", [personId]);
  if (!p.rows[0]) return false;
  const email = p.rows[0].email;
  const kind = email ? "email" : "person";
  const hash = email ? await emailHash(tx, email) : await sha256Hex(`person:${personId}`);
  const ins = await tx.query<{ id: string }>(
    "insert into workspace_dnc (workspace_id, kind, value_hash, reason, person_id) values ($1, $2, $3, 'wrong_person', $4) on conflict (workspace_id, kind, value_hash) do nothing returning id",
    [ws, kind, hash, personId],
  );
  return ins.rows.length > 0;
}

/** The 48-hour deadline job (scheduled with the reply runs). Returns how many contacts it added. */
export async function runWrongPersonDeadlines(db: Db, nowMs: number): Promise<number> {
  const due = await db.query<{ id: string; ws: string; person_id: string }>(
    `select r.id, r.workspace_id as ws, r.person_id from replies r
      where r.intent = 'wrong_person' and r.person_id is not null
        and r.status not in ('approved','scheduled','sent')
        and r.received_at <= ${ts("$1")} - interval '48 hours'
        and not exists (select 1 from workspace_dnc d where d.workspace_id = r.workspace_id and d.person_id = r.person_id)`,
    [nowMs],
  );
  let added = 0;
  for (const r of due.rows) {
    const res = await db.writeOnce(`reply.wrong_person_dnc:${r.id}`, (tx) => addToWorkspaceDnc(tx, r.ws, r.person_id));
    if (res.result) added++;
  }
  if (added) notifyChanged(["workspace_dnc"]);
  return added;
}

/** Called by the send path once an approved reply is sent (BP-12b): records it, and a wrong-person
 * contact joins the workspace do-not-contact list. */
export async function afterReplySent(db: Db, replyId: string, nowMs: number): Promise<void> {
  await db.writeOnce(`reply.sent:${replyId}`, async (tx) => {
    const r = await tx.query<{ ws: string; person_id: string | null; intent: string | null }>(
      "update replies set status = 'sent', handled_at = coalesce(handled_at, " + ts("$2") + ") where id = $1 returning workspace_id as ws, person_id, intent",
      [replyId, nowMs],
    );
    await tx.query("update reply_drafts set status = 'sent' where reply_id = $1 and status = 'approved'", [replyId]);
    const row = r.rows[0];
    if (row && row.intent === "wrong_person" && row.person_id) await addToWorkspaceDnc(tx, row.ws, row.person_id);
  });
}
