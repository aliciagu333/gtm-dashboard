/**
 * The sending-health guard (BP-13; GC-E1, GC-E2, GC-E3, F-S4-11, D470, D471). Counts a mailbox's
 * bounces and spam-like replies on the right windows, writes a health_events row for every alert,
 * pause, halt and resume, pauses the mailbox (or halts every mailbox on its sending domain), and
 * resets the ramp. Only the Owner's own click, after every checklist item, resumes: a job or an
 * agent never can, whatever role it claims.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { runAction, type ActionResult, type Role } from "@/lib/db/action";
import { HEALTH_THRESHOLDS, bounceAction, complaintAction, optOutAction, type BounceAction, type ComplaintDecision } from "./thresholds";

export { HEALTH_THRESHOLDS, bounceAction, complaintAction, optOutAction } from "./thresholds";

const DAY = 24 * 60 * 60_000;
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

export interface HealthCounts {
  sends7d: number;
  bounces7d: number;
  hardBounces24h: number;
  sends30d: number;
  spamLike30d: number;
  spamLike7d: number;
  optOuts30d: number;
}

/** Counts for one mailbox at `nowMs` (sends that Gmail accepted; a later report downgrades them). */
export async function healthCounts(db: Db | PgClient, mailboxId: string, nowMs: number): Promise<HealthCounts> {
  const r = await db.query<Record<keyof HealthCounts, number>>(
    `select
       count(*) filter (where s.attempted_at >= ${ts("$2")} - interval '7 days')::int as "sends7d",
       count(*) filter (where s.bounce_kind is not null and s.bounced_at >= ${ts("$2")} - interval '7 days'
                          and s.attempted_at >= ${ts("$2")} - interval '7 days')::int as "bounces7d",
       count(*) filter (where s.bounce_kind = 'hard' and s.bounced_at >= ${ts("$2")} - interval '24 hours')::int as "hardBounces24h",
       count(*) filter (where s.attempted_at >= ${ts("$2")} - interval '30 days')::int as "sends30d",
       0 as "spamLike30d", 0 as "spamLike7d", 0 as "optOuts30d"
     from sends s
    where s.mailbox_id = $1 and s.status in ('sent','send_unknown') and s.kind in ('first_touch','follow_up')
      and s.attempted_at <= ${ts("$2")}`,
    [mailboxId, nowMs],
  );
  const spam = await db.query<{ s30: number; s7: number; o30: number }>(
    `select count(*) filter (where r.intent = 'spam_like' and r.created_at >= ${ts("$2")} - interval '30 days')::int as s30,
            count(*) filter (where r.intent = 'spam_like' and r.created_at >= ${ts("$2")} - interval '7 days')::int as s7,
            count(*) filter (where r.intent = 'unsubscribe' and r.created_at >= ${ts("$2")} - interval '30 days')::int as o30
       from replies r where r.mailbox_id = $1`,
    [mailboxId, nowMs],
  ).catch(() => ({ rows: [{ s30: 0, s7: 0, o30: 0 }] }));
  const row = r.rows[0];
  return {
    sends7d: Number(row.sends7d),
    bounces7d: Number(row.bounces7d),
    hardBounces24h: Number(row.hardBounces24h),
    sends30d: Number(row.sends30d),
    spamLike30d: Number(spam.rows[0].s30),
    spamLike7d: Number(spam.rows[0].s7),
    optOuts30d: Number(spam.rows[0].o30),
  };
}

async function writeEvent(tx: PgClient, ws: string, e: { scope: "mailbox" | "domain"; scopeId: string; metric: string; action: string; value: number | null; nowMs: number }): Promise<void> {
  await tx.query(
    `insert into health_events (workspace_id, scope, scope_id, metric, action, value, created_at) values ($1, $2, $3, $4, $5, $6, ${ts("$7")})`,
    [ws, e.scope, e.scopeId, e.metric, e.action, e.value, e.nowMs],
  );
}

/** Pause one mailbox, or halt every mailbox on its sending domain; the ramp restarts at 10. */
export async function applyHealthAction(
  db: Db,
  ws: string,
  i: { mailboxId: string; action: "pause_mailbox" | "halt_domain"; metric: "bounce" | "complaint"; nowMs: number; value?: number | null },
): Promise<void> {
  await db.writeOnce(`health.${i.action}:${i.mailboxId}:${i.nowMs}`, async (tx) => {
    if (i.action === "pause_mailbox") {
      await tx.query("update mailboxes set paused_reason = 'health', clean_days = 0, daily_cap = least(daily_cap, 10) where id = $1", [i.mailboxId]);
      await writeEvent(tx, ws, { scope: "mailbox", scopeId: i.mailboxId, metric: i.metric, action: "pause", value: i.value ?? null, nowMs: i.nowMs });
    } else {
      const d = await tx.query<{ domain: string }>("select lower(split_part(coalesce(from_address, address), '@', 2)) as domain from mailboxes where id = $1", [i.mailboxId]);
      const domain = d.rows[0]?.domain ?? "";
      await tx.query("update mailboxes set paused_reason = 'health', clean_days = 0, daily_cap = least(daily_cap, 10) where lower(split_part(coalesce(from_address, address), '@', 2)) = $1", [domain]);
      const sd = await tx.query<{ id: string }>(`update sending_domains set halted_at = coalesce(halted_at, ${ts("$2")}) where lower(domain) = $1 returning id`, [domain, i.nowMs]);
      await writeEvent(tx, ws, { scope: "domain", scopeId: sd.rows[0]?.id ?? domain, metric: i.metric, action: "halt", value: i.value ?? null, nowMs: i.nowMs });
    }
    await tx.query("select audit_append($1, 'system', null, $2, $3, $4::jsonb)", [ws, `health.${i.action}`, i.mailboxId, JSON.stringify({ metric: i.metric })]);
  });
}

export interface HealthCheckResult {
  bounce: BounceAction;
  /** The decision with its rate (null = unknown, never 0%) and its source: the app's spam-like proxy (EM-50/51). */
  complaint: ComplaintDecision;
  optOut: "none" | "alert";
}

/** Run at each reply check: decide, write the events, and pause or halt when a threshold is crossed. */
export async function runHealthCheck(db: Db, ws: string, i: { mailboxId: string; nowMs: number }): Promise<HealthCheckResult> {
  const c = await healthCounts(db, i.mailboxId, i.nowMs);
  const bounce = bounceAction(c);
  const complaint = complaintAction(c);
  const optOut = optOutAction({ sends: c.sends30d, optOuts: c.optOuts30d });
  const already = await db.query<{ r: string | null }>("select paused_reason as r from mailboxes where id = $1", [i.mailboxId]);
  const pausedForHealth = already.rows[0]?.r === "health";
  const bounceRate = c.sends7d > 0 ? (100 * c.bounces7d) / c.sends7d : null;
  if (bounce === "pause" && !pausedForHealth) {
    await applyHealthAction(db, ws, { mailboxId: i.mailboxId, action: "pause_mailbox", metric: "bounce", nowMs: i.nowMs, value: bounceRate });
  } else if (bounce === "alert") {
    // One alert per mailbox per day, so a check every minute does not repeat it.
    await db.writeOnce(`health.alert.bounce:${i.mailboxId}:${Math.floor(i.nowMs / DAY)}`, async (tx) => {
      await writeEvent(tx, ws, { scope: "mailbox", scopeId: i.mailboxId, metric: "bounce", action: "alert", value: bounceRate, nowMs: i.nowMs });
    });
  }
  if (complaint.action !== "none" && !pausedForHealth) {
    await applyHealthAction(db, ws, { mailboxId: i.mailboxId, action: complaint.action, metric: "complaint", nowMs: i.nowMs, value: complaint.rate });
  }
  if (optOut === "alert") {
    await db.writeOnce(`health.alert.optout:${i.mailboxId}:${Math.floor(i.nowMs / DAY)}`, async (tx) => {
      await writeEvent(tx, ws, { scope: "mailbox", scopeId: i.mailboxId, metric: "opt_out", action: "alert", value: (100 * c.optOuts30d) / Math.max(1, c.sends30d), nowMs: i.nowMs });
    });
  }
  return { bounce, complaint, optOut };
}

/** What the Owner confirms before a health pause lifts (GC-E3). */
export const HEALTH_RESUME_CHECKLIST: readonly { id: string; label: string }[] = [
  { id: "list", label: "I removed or re-checked the addresses that bounced" },
  { id: "content", label: "I read the replies marked as spam-like and changed what caused them" },
  { id: "auth", label: "My domain's SPF, DKIM and DMARC still pass in Settings → Sending" },
  { id: "ramp", label: "I understand sending restarts slowly, at 10 emails a day" },
];

export interface HealthActor {
  ws: string;
  role: Role;
  actorId: string | null;
  /** Who pressed: only a person ("user") may lift a health pause. */
  actorKind: "user" | "job" | "agent";
}

export async function resumeAfterHealth(db: Db, actor: HealthActor, i: { mailboxId: string; checklist: readonly string[] }, nowMs: number): Promise<ActionResult<{ mailboxId: string }>> {
  if (actor.actorKind !== "user") return { ok: false, code: "forbidden", message: "Only the Owner can resume, after the checklist." };
  if (actor.role !== "owner") return { ok: false, code: "forbidden", message: "Only the Owner can resume, after the checklist." };
  const missing = HEALTH_RESUME_CHECKLIST.filter((c) => !i.checklist.includes(c.id));
  if (missing.length) return { ok: false, code: "invalid", message: `Finish the checklist first: ${missing.map((m) => m.label).join("; ")}.` };
  return runAction(db, { role: actor.role, ws: actor.ws, actorId: actor.actorId }, {
    name: "health.resume",
    idempotencyId: `health.resume:${i.mailboxId}:${nowMs}`,
    subject: i.mailboxId,
    run: async (tx) => {
      const d = await tx.query<{ domain: string }>("select lower(split_part(coalesce(from_address, address), '@', 2)) as domain from mailboxes where id = $1", [i.mailboxId]);
      await tx.query("update mailboxes set paused_reason = null, clean_days = 0, daily_cap = least(daily_cap, 10) where id = $1 and paused_reason = 'health'", [i.mailboxId]);
      // A halted domain is lifted with its last paused mailbox.
      const still = await tx.query<{ n: number }>("select count(*)::int as n from mailboxes where paused_reason = 'health' and lower(split_part(coalesce(from_address, address), '@', 2)) = $1", [d.rows[0]?.domain ?? ""]);
      if (Number(still.rows[0].n) === 0) await tx.query("update sending_domains set halted_at = null where lower(domain) = $1", [d.rows[0]?.domain ?? ""]);
      await writeEvent(tx, actor.ws, { scope: "mailbox", scopeId: i.mailboxId, metric: "health", action: "resume", value: null, nowMs });
      return { mailboxId: i.mailboxId };
    },
  });
}
