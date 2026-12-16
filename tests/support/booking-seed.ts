// BP-16 test seeds (D512): an account that is in sequence, built only from tables on main
// (BP-05a accounts/people, BP-03e mailboxes/sends). Before BP-07 and BP-12b land there are no
// sequence steps, so "the sequence" here is the account's outbox: step 1 is a sent row and
// the later steps are queued rows. The move approved -> in_sequence ("first step sent") waits
// for BP-12b's guard (D169), so the fixture writes the status with triggers off
// (`session_replication_role = replica`): state setup only, never product code (as BP-05b's
// tests/support/accounts.ts does).
import type { Db } from "./db";
import type { ActionContext, Role } from "../../src/lib/db/action";

/** A fixed, realistic instant (D153): Monday 2026-12-07 09:00 in Los Angeles. */
export const T0 = Date.parse("2026-12-07T17:00:00.000Z");
export const FOUNDER_ADDRESS = "founder@lane.example.com";

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces order by created_at limit 1")).rows[0].id;
}

export function approverCtx(ws: string, o: { role?: Role } = {}): ActionContext {
  return { role: o.role ?? "owner", ws, actorId: null };
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);
}

async function mailboxOf(db: Db, ws: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from mailboxes where workspace_id = $1 limit 1", [ws]);
  if (r.rows[0]) return r.rows[0].id;
  return (await db.raw.query<{ id: string }>("insert into mailboxes (workspace_id, address) values ($1, $2) returning id", [ws, FOUNDER_ADDRESS])).rows[0].id;
}

export interface SeededSequence {
  ws: string;
  accountId: string;
  personId: string;
  email: string;
  domain: string;
  /** The account's outbox rows in step order: [sent, queued, queued, ...]. */
  sendIds: string[];
}

let seq = 0;

/**
 * An account in `status` (default in_sequence) at `domain`, with one contact "Dana Reyes"
 * (dana@<domain>) and `steps` outbox rows: step 1 sent, the rest queued.
 */
export async function seedSequence(
  db: Db,
  o: { domain?: string; steps?: number; status?: "in_sequence" | "replied" | "approved" | "opportunity"; name?: string } = {},
): Promise<SeededSequence> {
  const ws = await wsOf(db);
  const domain = o.domain ?? "brightwell.example.com";
  const steps = o.steps ?? 3;
  const mailbox = await mailboxOf(db, ws);
  const accountId = (
    await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [ws, domain, o.name ?? domain.split(".")[0]])
  ).rows[0].id;
  const email = `dana@${domain}`;
  const personId = (
    await db.raw.query<{ id: string }>("insert into people (workspace_id, account_id, name, email) values ($1, $2, 'Dana Reyes', $3) returning id", [ws, accountId, email])
  ).rows[0].id;
  await db.raw.query("set session_replication_role = replica");
  try {
    await db.raw.query("update accounts set status = $2 where id = $1", [accountId, o.status ?? "in_sequence"]);
  } finally {
    await db.raw.query("set session_replication_role = default");
  }
  const sendIds: string[] = [];
  for (let i = 1; i <= steps; i++) {
    const n = ++seq;
    const r = await db.raw.query<{ id: string }>(
      `insert into sends (workspace_id, mailbox_id, person_id, account_id, kind, status, send_key, message_id, provider_thread_id, recipient, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(secs => $11))
       returning id`,
      [ws, mailbox, personId, accountId, i === 1 ? "first_touch" : "follow_up", i === 1 ? "sent" : "queued", `seed:${n}`, `<seed-${n}@lane.example.com>`, `thr-${accountId}`, email, i],
    );
    sendIds.push(r.rows[0].id);
  }
  return { ws, accountId, personId, email, domain, sendIds };
}

/** The account's outbox statuses in step order (the sequence before BP-07's steps exist). */
export async function stepStatuses(db: Db, s: SeededSequence): Promise<string[]> {
  const r = await db.query<{ id: string; status: string }>("select id, status from sends where id = any($1::uuid[])", [s.sendIds]);
  const by = new Map(r.rows.map((x) => [x.id, x.status]));
  return s.sendIds.map((id) => by.get(id) ?? "missing");
}

export async function accountStatus(db: Db, accountId: string): Promise<string> {
  return (await db.query<{ status: string }>("select status from accounts where id = $1", [accountId])).rows[0].status;
}
