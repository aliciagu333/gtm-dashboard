/**
 * Wrong person (GC-C4, D80, D101), BP-13's half: the person's unsent steps pause at once; the
 * contact joins THIS workspace's do-not-contact list (workspace_dnc, never the global opt-out list)
 * when the ask-for-owner reply goes out or 48 hours after the pause, whichever is first. Only that
 * contact: a colleague at the same company and the company's domain are untouched. The reply
 * itself is BP-15's. Every write goes through db.writeOnce and leaves one audit row.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { emailHash } from "../suppression/hash";

type Querier = Pick<PgClient, "query">;

export const WRONG_PERSON_WAIT_MS = 48 * 60 * 60 * 1000;
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

/** Unsent step statuses a wrong-person reply pauses (the person's own steps only). */
const PAUSABLE = ["draft", "ready", "approved", "scheduled", "preflight", "to_paste"] as const;
/** What the do-not-contact entry finally stops (the paused ones included). */
const STOPPABLE = [...PAUSABLE, "blocked", "pasted"] as const;

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Pause the person's unsent steps now (in an open transaction). Returns how many paused. */
export async function pauseWrongPersonIn(tx: Querier, ws: string, personId: string, nowMs: number): Promise<number> {
  const r = await tx.query<{ id: string }>(
    `update sequence_steps set status = 'blocked', blocked_reason = 'wrong_person'
      where workspace_id = $1 and person_id = $2 and status = any($3::text[]) returning id`,
    [ws, personId, [...PAUSABLE]],
  );
  await tx.query("select audit_append($1, 'system', null, 'wrong_person.paused', $2, $3::jsonb)", [
    ws,
    personId,
    JSON.stringify({ atMs: nowMs, pausedSteps: r.rows.length }),
  ]);
  return r.rows.length;
}

/** Add the contact (never the domain) to the workspace's do-not-contact list and stop their steps. */
async function addContactToDnc(tx: Querier, ws: string, personId: string, why: "ask_for_owner_sent" | "48h"): Promise<boolean> {
  const p = await tx.query<{ email: string | null }>("select email from people where id = $1 and workspace_id = $2", [personId, ws]);
  if (!p.rows[0]) return false;
  const email = p.rows[0].email?.trim() ? p.rows[0].email : null;
  const kind = email ? "email" : "person";
  const hash = email ? await emailHash(tx, email) : await sha256Hex(`person:${personId}`);
  const ins = await tx.query<{ id: string }>(
    `insert into workspace_dnc (workspace_id, kind, value_hash, reason, person_id) values ($1, $2, $3, 'wrong_person', $4)
     on conflict (workspace_id, kind, value_hash) do nothing returning id`,
    [ws, kind, hash, personId],
  );
  await tx.query(
    `update sequence_steps set status = 'cancelled', cancel_reason = 'wrong_person'
      where workspace_id = $1 and person_id = $2 and status = any($3::text[])`,
    [ws, personId, [...STOPPABLE]],
  );
  await tx.query("update sends set status = 'cancelled', cancel_reason = 'wrong_person' where workspace_id = $1 and person_id = $2 and status = 'queued'", [ws, personId]);
  const added = ins.rows.length > 0;
  if (added) {
    await tx.query("select audit_append($1, 'system', null, 'workspace_dnc.add', $2, $3::jsonb)", [ws, personId, JSON.stringify({ reason: "wrong_person", why, kind })]);
  }
  return added;
}

const onDnc = async (q: Querier, ws: string, personId: string) =>
  (await q.query("select 1 from workspace_dnc where workspace_id = $1 and person_id = $2 limit 1", [ws, personId])).rows.length > 0;

/** A wrong-person reply was caught: pause the person's steps at once (GC-C4). */
export async function pauseForWrongPerson(db: Db, ws: string, personId: string, nowMs: number): Promise<{ paused: number }> {
  const r = await db.writeOnce(`wrong_person.pause:${ws}:${personId}:${nowMs}`, (tx) => pauseWrongPersonIn(tx, ws, personId, nowMs));
  return { paused: r.result ?? 0 };
}

/** The ask-for-owner reply went out (BP-15's send path calls this): the contact joins the list now. */
export async function onAskForOwnerSent(db: Db, ws: string, personId: string, nowMs: number): Promise<{ added: boolean }> {
  const r = await db.writeOnce(`wrong_person.asked:${ws}:${personId}:${nowMs}`, async (tx) => {
    if (await onDnc(tx, ws, personId)) return false;
    return addContactToDnc(tx, ws, personId, "ask_for_owner_sent");
  });
  return { added: !!r.result };
}

/** The 48 h job: every contact paused as the wrong person 48 h ago or more, not yet listed, joins the list. */
export async function wrongPersonSweep(db: Db, ws: string, nowMs: number): Promise<{ added: number }> {
  const due = await db.query<{ person_id: string }>(
    `select distinct a.subject as person_id from audit_log a
      where a.ws = $1 and a.action = 'wrong_person.paused'
        and ${ts("(a.detail->>'atMs')")} <= ${ts("$2")} - interval '48 hours'
        and not exists (select 1 from workspace_dnc d where d.workspace_id::text = a.ws and d.person_id::text = a.subject)`,
    [ws, nowMs],
  );
  let added = 0;
  for (const row of due.rows) {
    const r = await db.writeOnce(`wrong_person.48h:${ws}:${row.person_id}`, async (tx) => {
      if (await onDnc(tx, ws, row.person_id)) return false;
      return addContactToDnc(tx, ws, row.person_id, "48h");
    });
    if (r.result) added++;
  }
  return { added };
}
