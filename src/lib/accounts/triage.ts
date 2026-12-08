/**
 * Single-item triage handlers for an account (D627): Later (snooze until a date) and Skip (park
 * with one of BP-08's four reasons). Both are offered only before approval, so an account that is
 * approved, sending or past it is refused with a reason and left untouched; the Account state
 * machine trigger still guards the status move. Bulk triage (BP-29) calls these one row at a time;
 * BP-08 and BP-25 build their screens on the same handlers.
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const SKIP_REASONS = ["wrong_fit", "bad_timing", "already_talking", "other"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
export const isSkipReason = (r: unknown): r is SkipReason => (SKIP_REASONS as readonly unknown[]).includes(r);

/** Statuses before approval: the only ones triage may touch. */
export const TRIAGE_STATUSES = ["universe", "watch", "queued", "awaiting_owner"] as const;
/** "Later" snoozes for 30 days unless a date is given. */
export const LATER_MS = 30 * 24 * 60 * 60 * 1000;

export type TriageOutcome = { ok: true } | { ok: false; reason: string };

const STATUS_WORDS: Record<string, string> = {
  approved: "it is already approved",
  in_sequence: "its sequence is already sending",
  replied: "it has replied",
  meeting: "it has a meeting",
  opportunity: "it is an open deal",
  won: "it is won",
  lost: "it is closed",
  suppressed: "it is on the do-not-contact list",
  parked: "it is already skipped",
};

async function lockAccount(tx: PgClient, ws: string, id: string): Promise<{ status: string } | null> {
  const r = await tx.query<{ status: string }>("select status from accounts where workspace_id = $1 and id = $2 for update", [ws, id]);
  return r.rows[0] ?? null;
}

function refuse(status: string): TriageOutcome {
  return { ok: false, reason: `Not changed: ${STATUS_WORDS[status] ?? `it is ${status.replace(/_/g, " ")}`}.` };
}

export async function laterAccountTx(tx: PgClient, a: { ws: string; id: string; nowMs: number; untilMs?: number }): Promise<TriageOutcome> {
  const row = await lockAccount(tx, a.ws, a.id);
  if (!row) return { ok: false, reason: "Not found." };
  if (!(TRIAGE_STATUSES as readonly string[]).includes(row.status)) return refuse(row.status);
  const until = a.untilMs ?? a.nowMs + LATER_MS;
  await tx.query("update accounts set snoozed_until = to_timestamp($3::double precision / 1000) where workspace_id = $1 and id = $2", [a.ws, a.id, until]);
  return { ok: true };
}

export async function skipAccountTx(tx: PgClient, a: { ws: string; id: string; reason: SkipReason }): Promise<TriageOutcome> {
  if (!isSkipReason(a.reason)) return { ok: false, reason: "Pick a reason." };
  const row = await lockAccount(tx, a.ws, a.id);
  if (!row) return { ok: false, reason: "Not found." };
  if (!(TRIAGE_STATUSES as readonly string[]).includes(row.status)) return refuse(row.status);
  await tx.query("update accounts set status = 'parked', disqualifier = $3 where workspace_id = $1 and id = $2", [a.ws, a.id, `skipped: ${a.reason}`]);
  return { ok: true };
}

/** Single-item Later through the action wrapper (the bulk path calls laterAccountTx inside its own runAction). */
export function laterAccount(db: Db, ctx: ActionContext, a: { id: string; nowMs: number; untilMs?: number; idempotencyId: string }): Promise<ActionResult<TriageOutcome>> {
  return runAction(db, ctx, {
    name: "account.later",
    idempotencyId: a.idempotencyId,
    input: { id: a.id, until: a.untilMs ?? null },
    subject: a.id,
    run: (tx) => laterAccountTx(tx, { ws: ctx.ws, id: a.id, nowMs: a.nowMs, untilMs: a.untilMs }),
  });
}

/** Single-item Skip through the action wrapper. */
export function skipAccount(db: Db, ctx: ActionContext, a: { id: string; reason: SkipReason; idempotencyId: string }): Promise<ActionResult<TriageOutcome>> {
  return runAction(db, ctx, {
    name: "account.skip",
    idempotencyId: a.idempotencyId,
    input: { id: a.id, reason: a.reason },
    subject: a.id,
    run: (tx) => skipAccountTx(tx, { ws: ctx.ws, id: a.id, reason: a.reason }),
  });
}
