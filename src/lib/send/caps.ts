/**
 * Daily sending caps (BP-12a: GC-B1, GC-B2, GC-B3, GC-J5, F-S4-04, D450, D451).
 *
 * - The ramp: a mailbox starts at 10 emails a day and gains 5 every 3 clean days, up to 30
 *   (rampCap). A health pause restarts it at 10 (migration v34 trigger on health_events).
 * - A mailbox's cap is min(its daily_cap, the ramp, 30); a sending domain's cap is min(30, its
 *   sending_domains.daily_cap) across ALL its mailboxes (GC-B3). A new mailbox on the same domain
 *   starts its own ramp at 10.
 * - Every email counts (first touches, follow-ups, replies, manual Mark sent); LinkedIn never
 *   takes a slot (GC-B2). Callers reserve a slot for emails only.
 * - Counters (send_counters) are kept per mailbox and per lower-case domain for the mailbox's
 *   own calendar day (capDay). Unused cap is never carried over: a new day is a new row.
 * - reserveSlot is one transaction with a fixed lock order, mailbox then domain (DB-30, DB-31),
 *   and also respects Gmail's rolling 24 hours (EM-04).
 * - A reservation whose send never happened is given back by the sweeper after its TTL (DB-32),
 *   a scheduled job with a heartbeat (JOB-43).
 * - Idempotency ids here are never used as send keys; they come from getRandomValues (JOB-04).
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { beat } from "@/lib/jobs/health";
import { dayKey } from "./session";

export const RAMP = { start: 10, step: 5, everyDays: 3, max: 30 } as const;
/** The hard ceiling per mailbox and per sending domain (GC-B1, GC-B3). */
export const HARD_CAP = RAMP.max;
/** A reservation with no send after this long is released by the sweeper (DB-32). */
export const RESERVATION_TTL_MS = 15 * 60_000;
/** How often the reservation sweeper runs; its heartbeat kind is "send_reservations" (JOB-43). */
export const RESERVATION_SWEEP_PERIOD_MS = 5 * 60_000;
export const RESERVATION_SWEEP_KIND = "send_reservations";
const DAY_MS = 24 * 60 * 60_000;

export type CapScope = "mailbox" | "domain";

/** Plain words for a refused reservation (UI_COPY: "cap" is "daily limit"). */
export const CAP_REASONS: Record<CapScope, string> = {
  mailbox: "This mailbox reached its daily limit. It sends again tomorrow.",
  domain: "Your sending domain reached its daily limit (all its mailboxes together). It sends again tomorrow.",
};

/** min(30, 10 + 5·⌊cleanDays/3⌋). */
export function rampCap(cleanDays: number): number {
  const d = Number.isFinite(cleanDays) && cleanDays > 0 ? Math.floor(cleanDays) : 0;
  return Math.min(RAMP.max, RAMP.start + RAMP.step * Math.floor(d / RAMP.everyDays));
}

/** The mailbox's local calendar day the counters use, "YYYY-MM-DD". */
export function capDay(nowMs: number, zone: string | null | undefined): string {
  try {
    return dayKey(nowMs, zone || "UTC");
  } catch {
    return dayKey(nowMs, "UTC");
  }
}

/** Gmail counts a rolling 24 h: true while fewer than `cap` sends fall in the last 24 h (EM-04). */
export function withinRolling24h(sentAtMs: number[], nowMs: number, cap: number): boolean {
  const since = nowMs - DAY_MS;
  return sentAtMs.filter((t) => t > since).length < cap;
}

// ---- The pure reservation (the 10,000-run property, D450) ----

export interface CapState {
  mailboxes: Record<string, { domain: string; cap: number; count: number }>;
  domains: Record<string, { cap: number; count: number }>;
}

export type PureReservation = { ok: true; state: CapState } | { ok: false; scope: CapScope; state: CapState };

/** Grant a slot exactly when the mailbox and its domain both have room; mailbox checked first. */
export function reservePure(state: CapState, mailboxId: string): PureReservation {
  const m = state.mailboxes[mailboxId];
  if (!m || m.count >= Math.min(m.cap, HARD_CAP)) return { ok: false, scope: "mailbox", state };
  const d = state.domains[m.domain];
  if (!d || d.count >= Math.min(d.cap, HARD_CAP)) return { ok: false, scope: "domain", state };
  return {
    ok: true,
    state: {
      mailboxes: { ...state.mailboxes, [mailboxId]: { ...m, count: m.count + 1 } },
      domains: { ...state.domains, [m.domain]: { ...d, count: d.count + 1 } },
    },
  };
}

// ---- Database ----

interface MailboxCapRow {
  id: string;
  workspace_id: string;
  daily_cap: number;
  clean_days: number;
  time_zone: string | null;
  domain: string;
  domain_cap: number | null;
}

const MAILBOX_SQL = `
  select m.id, m.workspace_id, m.daily_cap, m.clean_days, m.time_zone, x.domain,
         (select sd.daily_cap from sending_domains sd where sd.domain = x.domain) as domain_cap
    from mailboxes m
    cross join lateral (select lower(split_part(coalesce(m.from_address, m.address), '@', 2)) as domain) x
   where m.id = $1`;

async function loadMailbox(q: Pick<PgClient, "query">, mailboxId: string): Promise<MailboxCapRow | null> {
  const r = await q.query<MailboxCapRow>(MAILBOX_SQL, [mailboxId]);
  return r.rows[0] ?? null;
}

function capsOf(m: MailboxCapRow): { mailbox: number; domain: number } {
  return {
    mailbox: Math.max(0, Math.min(Number(m.daily_cap), rampCap(Number(m.clean_days)), HARD_CAP)),
    domain: Math.max(0, Math.min(m.domain_cap === null ? HARD_CAP : Number(m.domain_cap), HARD_CAP)),
  };
}

/** min(daily_cap, rampCap(clean_days), 30); 0 for an unknown mailbox (fail closed). */
export async function mailboxCap(db: Db | PgClient, mailboxId: string): Promise<number> {
  const m = await loadMailbox(db, mailboxId);
  return m ? capsOf(m).mailbox : 0;
}

function idem(prefix: string): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return `${prefix}:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export type Reservation = { ok: true; day: string } | { ok: false; scope: CapScope; reason: string };

const refuse = (scope: CapScope): Reservation => ({ ok: false, scope, reason: CAP_REASONS[scope] });

/**
 * Reserve one slot inside a transaction the caller already holds (e.g. manual Mark sent). Locks
 * the mailbox counter, then the domain counter (one fixed order on every path, DB-31).
 */
export async function reserveSlotTx(tx: PgClient, a: { mailboxId: string; nowMs: number }): Promise<Reservation> {
  const m = await loadMailbox(tx, a.mailboxId);
  if (!m) return refuse("mailbox");
  if (!m.domain) return refuse("domain");
  const caps = capsOf(m);
  const day = capDay(a.nowMs, m.time_zone);

  // Gmail's own window is a rolling 24 h, not our calendar day (EM-04).
  const rolling = await tx.query<{ n: number }>(
    "select count(*)::int as n from sends where mailbox_id = $1 and sent_at > to_timestamp($2::double precision / 1000)",
    [a.mailboxId, a.nowMs - DAY_MS],
  );
  if (Number(rolling.rows[0].n) >= caps.mailbox) return refuse("mailbox");

  await tx.query(
    `insert into send_counters (scope, scope_id, day, count) values ('mailbox', $1, $3::date, 0), ('domain', $2, $3::date, 0)
     on conflict (scope, scope_id, day) do nothing`,
    [a.mailboxId, m.domain, day],
  );
  const locked = await tx.query<{ scope: CapScope; count: number }>(
    `select scope, count from send_counters
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))
      order by case scope when 'mailbox' then 0 else 1 end
      for update`,
    [a.mailboxId, m.domain, day],
  );
  const count = (s: CapScope) => Number(locked.rows.find((r) => r.scope === s)?.count ?? 0);
  if (count("mailbox") >= caps.mailbox) return refuse("mailbox");
  if (count("domain") >= caps.domain) return refuse("domain");
  await tx.query(
    `update send_counters set count = count + 1
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))`,
    [a.mailboxId, m.domain, day],
  );
  return { ok: true, day };
}

/**
 * A manual-path email with no connected mailbox (D455): it still counts (GC-B2). It takes a slot on
 * a per-workspace "manual" counter capped at the ramp's start (no clean-day history without a
 * mailbox, so the safe low cap) and on the founder's domain counter. No founder address known =
 * refused (fail closed).
 */
export async function reserveManualSlotTx(tx: PgClient, a: { ws: string; founderEmail: string | null; nowMs: number }): Promise<Reservation> {
  const domain = (a.founderEmail ?? "").trim().toLowerCase().split("@")[1] ?? "";
  if (!domain) return refuse("domain");
  const scopeId = `manual:${a.ws}`;
  const day = capDay(a.nowMs, null);
  const capRow = await tx.query<{ cap: number | null }>("select daily_cap as cap from sending_domains where domain = $1", [domain]);
  const domainCap = Math.min(HARD_CAP, capRow.rows[0]?.cap ?? HARD_CAP);
  await tx.query(
    `insert into send_counters (scope, scope_id, day, count) values ('mailbox', $1, $3::date, 0), ('domain', $2, $3::date, 0)
     on conflict (scope, scope_id, day) do nothing`,
    [scopeId, domain, day],
  );
  const locked = await tx.query<{ scope: CapScope; count: number }>(
    `select scope, count from send_counters
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))
      order by case scope when 'mailbox' then 0 else 1 end
      for update`,
    [scopeId, domain, day],
  );
  const count = (sc: CapScope) => Number(locked.rows.find((r) => r.scope === sc)?.count ?? 0);
  if (count("mailbox") >= RAMP.start) return refuse("mailbox");
  if (count("domain") >= domainCap) return refuse("domain");
  await tx.query(
    `update send_counters set count = count + 1
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))`,
    [scopeId, domain, day],
  );
  return { ok: true, day };
}

/** Reserve one email slot on the mailbox and its domain, atomically (DB-30). */
export async function reserveSlot(db: Db, a: { mailboxId: string; nowMs: number }): Promise<Reservation> {
  const r = await db.writeOnce(idem(`send.reserve:${a.mailboxId}`), (tx) => reserveSlotTx(tx, a));
  return r.result ?? refuse("mailbox");
}

/** Give one slot back, inside the caller's transaction. Never below 0; domain only with mailbox. */
export async function releaseSlotTx(tx: PgClient, a: { mailboxId: string; day: string }): Promise<boolean> {
  const m = await loadMailbox(tx, a.mailboxId);
  if (!m) return false;
  const down = await tx.query(
    "update send_counters set count = count - 1 where scope = 'mailbox' and scope_id = $1 and day = $2::date and count > 0 returning id",
    [a.mailboxId, a.day],
  );
  if (down.rows.length === 0) return false;
  if (m.domain) {
    await tx.query("update send_counters set count = count - 1 where scope = 'domain' and scope_id = $1 and day = $2::date and count > 0", [
      m.domain,
      a.day,
    ]);
  }
  return true;
}

/** Give back a slot reserved for an email that was not sent (held, refused, cancelled). */
export async function releaseSlot(db: Db, a: { mailboxId: string; day: string }): Promise<void> {
  await db.writeOnce(idem(`send.release:${a.mailboxId}`), (tx) => releaseSlotTx(tx, a));
}

// ---- The reservation sweeper (DB-32, JOB-43) ----

/** Rows that may hold a ghost slot: never sent and not possibly in Gmail (sending/send_unknown stay). */
const SWEEPABLE = ["queued", "failed_not_sent", "cancelled"];

/** Release every reservation older than the TTL whose send never happened. Returns how many. */
export async function sweepReservations(db: Db, a: { nowMs: number }): Promise<number> {
  const due = await db.query<{ id: string; mailbox_id: string; reserved_ms: number }>(
    `select id, mailbox_id, (extract(epoch from reserved_at) * 1000)::float8 as reserved_ms from sends
      where reserved_at is not null and sent_at is null and status = any($1::text[])
        and reserved_at <= to_timestamp($2::double precision / 1000)`,
    [SWEEPABLE, a.nowMs - RESERVATION_TTL_MS],
  );
  let released = 0;
  for (const row of due.rows) {
    const r = await db.writeOnce(idem(`send.sweep:${row.id}`), async (tx) => {
      const claim = await tx.query(
        `update sends set reserved_at = null where id = $1 and reserved_at is not null and sent_at is null and status = any($2::text[]) returning id`,
        [row.id, SWEEPABLE],
      );
      if (claim.rows.length === 0) return false;
      const m = await loadMailbox(tx, row.mailbox_id);
      await releaseSlotTx(tx, { mailboxId: row.mailbox_id, day: capDay(Number(row.reserved_ms), m?.time_zone) });
      return true;
    });
    if (r.result) released++;
  }
  return released;
}

/** The scheduled sweeper: sweep, then beat so the watchdog sees it is alive. */
export async function runReservationSweepJob(db: Db, a: { ws: string; nowMs: number }): Promise<{ released: number }> {
  const released = await sweepReservations(db, { nowMs: a.nowMs });
  await beat(db, { ws: a.ws, kind: RESERVATION_SWEEP_KIND, periodMs: RESERVATION_SWEEP_PERIOD_MS, nowMs: a.nowMs });
  return { released };
}

// ---- Lower-only daily limit (SEND.cap.lower) ----

class CapRefusal extends Error {}

/** SEND.cap.lower: set a mailbox's daily limit at or below what the ramp allows today, never above. */
export async function lowerDailyCap(
  db: Db,
  ctx: ActionContext,
  a: { mailboxId: string; cap: number; idempotencyId: string },
): Promise<ActionResult<{ cap: number }>> {
  try {
    return await runAction(db, ctx, {
      name: "send.cap.lower",
      idempotencyId: a.idempotencyId,
      subject: a.mailboxId,
      input: a,
      validate: (i) => {
        const cap = (i as typeof a).cap;
        if (!Number.isInteger(cap) || cap < 0) return "Enter a whole number of emails a day, 0 or more.";
        if (cap > HARD_CAP) return `The daily limit is at most ${HARD_CAP} emails a day per mailbox.`;
        return true;
      },
      run: async (tx) => {
        const m = await loadMailbox(tx, a.mailboxId);
        if (!m || m.workspace_id !== ctx.ws) throw new CapRefusal("That mailbox isn't connected.");
        const ramp = rampCap(Number(m.clean_days));
        if (a.cap > ramp) {
          throw new CapRefusal(`The daily limit can only be lowered. Right now this mailbox can send up to ${ramp} emails a day.`);
        }
        await tx.query("update mailboxes set daily_cap = $2 where id = $1", [a.mailboxId, a.cap]);
        return { cap: a.cap };
      },
    });
  } catch (e) {
    if (e instanceof CapRefusal) return { ok: false, code: "invalid", message: e.message };
    throw e;
  }
}

// ---- Carry-over of work, never of cap (F-S4-04, GC-J5) ----

/**
 * Approved emails on this mailbox that were held by the daily limit go first on the day of
 * `nowMs`; the review queue then offers that many fewer new drafts. Unused cap is never added.
 */
export async function carryOverPlan(db: Db, a: { ws: string; mailboxId: string; nowMs: number }): Promise<{ carried: string[]; newDrafts: number }> {
  const r = await db.query<{ id: string }>(
    `select st.id from sequence_steps st join sequences s on s.id = st.sequence_id
      where st.workspace_id = $1 and s.mailbox_id = $2 and st.channel = 'email'
        and st.status in ('approved','scheduled','preflight','blocked')
        and st.blocked_reason ilike '%daily limit%'
        and (st.scheduled_for is null or st.scheduled_for <= to_timestamp($3::double precision / 1000))
      order by st.scheduled_for nulls first, st.created_at, st.id`,
    [a.ws, a.mailboxId, a.nowMs],
  );
  const carried = r.rows.map((x) => x.id);
  const cap = await mailboxCap(db, a.mailboxId);
  return { carried, newDrafts: Math.max(0, cap - carried.length) };
}
