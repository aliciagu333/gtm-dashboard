/**
 * Shared reads and writes for the reply follow-ups (BP-26, F-S5-05..F-S5-11, D590, D594): the
 * dated tasks (one per kind and source, so a re-run never doubles a task), new dated signals on an
 * account, and the do-not-contact checks. Nothing here sends: every message is a draft that needs
 * the Owner's approval through the normal reply card.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { isSuppressedTarget } from "../suppression/check";

export type Q = Pick<PgClient, "query">;
export type TaskKind = "not_now" | "no_show_slots" | "ooo_delegate" | "referral" | "re_engage";

export const FOLLOWUP_DAY_MS = 86_400_000;
export const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

export const OPTED_OUT = (name: string) => `${name} opted out (on your do-not-contact list), so they can't be contacted.`;

export interface TaskRow {
  id: string;
  kind: TaskKind;
  account_id: string | null;
  person_id: string | null;
  due_ms: number;
  status: string;
  source_ref: string;
  draft_id: string | null;
  note: string | null;
  created_ms: number;
}

const TASK_COLS = `id, kind, account_id, person_id, (extract(epoch from due_at) * 1000)::float8 as due_ms, status, source_ref, draft_id, note,
  (extract(epoch from created_at) * 1000)::float8 as created_ms`;

const toTask = (r: TaskRow): TaskRow => ({ ...r, due_ms: Number(r.due_ms), created_ms: Number(r.created_ms) });

export async function taskBySource(q: Q, kind: TaskKind, sourceRef: string): Promise<TaskRow | null> {
  const r = await q.query<TaskRow>(`select ${TASK_COLS} from tasks where kind = $1 and source_ref = $2`, [kind, sourceRef]);
  return r.rows[0] ? toTask(r.rows[0]) : null;
}

export async function taskById(q: Q, ws: string, id: string): Promise<TaskRow | null> {
  const r = await q.query<TaskRow>(`select ${TASK_COLS} from tasks where id::text = $1 and workspace_id = $2`, [id, ws]);
  return r.rows[0] ? toTask(r.rows[0]) : null;
}

/** Insert a task once per (kind, source_ref); returns the id and whether this call made it. */
export async function insertTaskOnce(
  tx: Q,
  t: { ws: string; kind: TaskKind; accountId: string | null; personId: string | null; dueMs: number; sourceRef: string; draftId?: string | null; note?: string | null },
): Promise<{ id: string; created: boolean }> {
  const ins = await tx.query<{ id: string }>(
    `insert into tasks (workspace_id, kind, account_id, person_id, due_at, source_ref, draft_id, note)
     values ($1, $2, $3, $4, ${ts("$5")}, $6, $7, $8) on conflict (kind, source_ref) do nothing returning id`,
    [t.ws, t.kind, t.accountId, t.personId, t.dueMs, t.sourceRef, t.draftId ?? null, t.note ?? null],
  );
  if (ins.rows[0]) return { id: ins.rows[0].id, created: true };
  const cur = await taskBySource(tx, t.kind, t.sourceRef);
  return { id: cur!.id, created: false };
}

/** A job's write (no user click): one transaction, exactly once, with an audit row (BR-3). */
export async function jobWrite<T>(db: Db, key: string, ws: string, action: string, subject: string | null, fn: (tx: PgClient) => Promise<T>): Promise<T | null> {
  const r = await db.writeOnce(key, async (tx) => {
    const out = await fn(tx);
    await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [ws, "job", null, action, subject, "{}"]);
    return out;
  });
  return r.result;
}

export interface Signal {
  sourceId: string;
  publishedMs: number;
  kind: string;
  text: string | null;
}

/**
 * Dated signals on the account (a source with a signal kind and its own published date, cited by a
 * claim about the account), published after `afterMs` and not after `nowMs`, oldest first. An
 * undated source never counts.
 */
export async function datedSignals(q: Q, accountId: string, afterMs: number, nowMs: number): Promise<Signal[]> {
  const r = await q.query<{ id: string; pub_ms: number; signal: string; claim_text: string | null }>(
    `select distinct on (s.published_at, s.id) s.id, (extract(epoch from s.published_at) * 1000)::float8 as pub_ms, s.signal, c.claim_text
       from accounts a
       join evidence_claims c on c.workspace_id = a.workspace_id and (c.subject = a.domain_norm or c.subject = a.id::text)
       join sources s on s.id = c.source_id
      where a.id = $1 and s.signal is not null and s.published_at is not null
        and s.published_at > ${ts("$2")} and s.published_at <= ${ts("$3")}
      order by s.published_at, s.id`,
    [accountId, afterMs, nowMs],
  );
  return r.rows.map((x) => ({ sourceId: x.id, publishedMs: Number(x.pub_ms), kind: x.signal, text: x.claim_text }));
}

/** People at the account with an address, and whether each is on the do-not-contact list. */
export async function contactsWithSuppression(q: Q, accountId: string): Promise<Array<{ id: string; name: string; email: string; suppressed: boolean }>> {
  const r = await q.query<{ id: string; name: string; email: string }>("select id, name, email from people where account_id = $1 and email is not null order by created_at", [accountId]);
  const out = [];
  for (const p of r.rows) out.push({ ...p, suppressed: await isSuppressedTarget(q, { email: p.email }) });
  return out;
}

/** True when no one at the account may be contacted (every address, or the domain, opted out). */
export async function accountSuppressed(q: Q, accountId: string): Promise<boolean> {
  const a = await q.query<{ domain_norm: string | null }>("select domain_norm from accounts where id = $1", [accountId]);
  const domain = a.rows[0]?.domain_norm;
  if (domain && (await isSuppressedTarget(q, { domain }))) return true;
  const people = await contactsWithSuppression(q, accountId);
  return people.length > 0 && people.every((p) => p.suppressed);
}

/** The reply a follow-up starts from, with its person and account. */
export async function replyInfo(q: Q, replyId: string): Promise<{ id: string; ws: string; personId: string | null; accountId: string | null; receivedMs: number; auto: boolean; body: string; personEmail: string | null } | null> {
  const r = await q.query<{ id: string; workspace_id: string; person_id: string | null; account_id: string | null; received_ms: number; is_auto_reply: boolean; body: string | null; email: string | null }>(
    `select r.id, r.workspace_id, r.person_id, coalesce(r.account_id, p.account_id) as account_id, (extract(epoch from r.received_at) * 1000)::float8 as received_ms,
            r.is_auto_reply, b.body_text as body, p.email
       from replies r left join people p on p.id = r.person_id left join reply_bodies b on b.reply_id = r.id
      where r.id::text = $1`,
    [replyId],
  );
  const x = r.rows[0];
  if (!x) return null;
  return { id: x.id, ws: x.workspace_id, personId: x.person_id, accountId: x.account_id, receivedMs: Number(x.received_ms), auto: x.is_auto_reply, body: x.body ?? "", personEmail: x.email };
}

/** "Northwind" from "northwind.example.com". */
export function nameFromDomain(domain: string): string {
  const first = domain.split(".")[0] ?? domain;
  return first.charAt(0).toUpperCase() + first.slice(1);
}
