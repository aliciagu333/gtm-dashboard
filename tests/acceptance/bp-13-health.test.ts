// BP-13 acceptance (tests-first, tests-ahead draft): the health guard (F-S4-11, GC-E1, GC-E2, GC-E3).
// Rates on the right denominators, Owner-only resume after a checklist, ramp restart.
//
// Module API these tests fix:
//   @/lib/health/guard  HEALTH_THRESHOLDS (constants with source comments, EM-56)
//                       bounceAction({ sends7d, bounces7d, hardBounces24h }) -> "none" | "alert" | "pause"
//                       complaintAction({ sends30d, spamLike30d, spamLike7d })
//                         -> { action: "none" | "pause_mailbox" | "halt_domain"; rate: number | null; source: "proxy" }
//                       optOutAction({ sends, optOuts }) -> "none" | "alert"
//                       runHealthCheck(db, ws, { mailboxId, nowMs }) -> { bounce, complaint, optOut } (writes health_events, pauses)
//                       applyHealthAction(db, ws, { mailboxId, action: "pause_mailbox" | "halt_domain", metric, nowMs })
//                       HEALTH_RESUME_CHECKLIST: readonly { id: string; label: string }[]
//                       resumeAfterHealth(db, actor: { ws, role, actorId, actorKind: "user" | "job" | "agent" },
//                         { mailboxId, checklist: string[] }, nowMs) -> ActionResult
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, HOUR, T0, TS, count, seedMailbox, seedSends, wsOf } from "../support/optout";
import {
  bounceAction,
  complaintAction,
  optOutAction,
  runHealthCheck,
  applyHealthAction,
  resumeAfterHealth,
  HEALTH_RESUME_CHECKLIST,
} from "@/lib/health/guard";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const allChecked = () => HEALTH_RESUME_CHECKLIST.map((c: { id: string }) => c.id);

async function bounce(d: Db, sendId: string, atMs: number, kind: "hard" | "soft" = "hard") {
  await d.query(`update sends set bounce_kind = $2, bounced_at = ${TS(3)} where id = $1`, [sendId, kind, atMs]);
}

describe("BP-13 bounce thresholds (GC-E1, F-S4-11)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given 51 sends and 2 bounces in 7 days Then the mailbox pauses; at ≥1% an alert fires first (GC-E1, F-S4-11)."
  it("51 sends: 1 bounce alerts, 2 bounces pause the mailbox (health_events written each time)", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const { mailboxId } = await seedMailbox(d);
    const sends = await seedSends(d, mailboxId, 51, T0 - 3 * DAY);
    await bounce(d, sends[0].id, T0 - 2 * DAY, "soft");
    const first = await runHealthCheck(d, ws, { mailboxId, nowMs: T0 });
    expect(first.bounce).toBe("alert");
    expect((await d.query<{ paused_reason: string | null }>("select paused_reason from mailboxes where id = $1", [mailboxId])).rows[0].paused_reason).toBeNull();
    await bounce(d, sends[1].id, T0 - DAY, "soft");
    const second = await runHealthCheck(d, ws, { mailboxId, nowMs: T0 });
    expect(second.bounce).toBe("pause");
    expect((await d.query<{ paused_reason: string | null }>("select paused_reason from mailboxes where id = $1", [mailboxId])).rows[0].paused_reason).toBe("health");
    const ev = await d.query<{ action: string }>("select action from health_events order by created_at");
    expect(ev.rows.map((r) => r.action)).toEqual(["alert", "pause"]);
  });

  // @spec: docs/design/FEATURES.md "Simulated 1% spike alerts; 2.1% (rolling 7 days, ≥50 sends) pauses; exactly 2% only alerts"
  it("exactly 1% alerts, exactly 2% only alerts, just over 2% pauses; nothing below 1%", () => {
    expect(bounceAction({ sends7d: 100, bounces7d: 0, hardBounces24h: 0 })).toBe("none");
    expect(bounceAction({ sends7d: 200, bounces7d: 1, hardBounces24h: 0 })).toBe("none"); // 0.5%
    expect(bounceAction({ sends7d: 100, bounces7d: 1, hardBounces24h: 0 })).toBe("alert"); // 1%
    expect(bounceAction({ sends7d: 100, bounces7d: 2, hardBounces24h: 0 })).toBe("alert"); // exactly 2%
    expect(bounceAction({ sends7d: 143, bounces7d: 3, hardBounces24h: 0 })).toBe("pause"); // 2.098%
    expect(bounceAction({ sends7d: 51, bounces7d: 2, hardBounces24h: 0 })).toBe("pause"); // 3.9%
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Bounces: alert at ≥1%, pause the mailbox at >2% (rolling 7 days, after ≥50 sends, L)"
  it("bounces older than 7 days and sends outside the window are not counted; under 50 sends never pauses on the rate", async () => {
    expect(bounceAction({ sends7d: 49, bounces7d: 2, hardBounces24h: 0 })).toBe("alert");
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const { mailboxId } = await seedMailbox(d);
    const old = await seedSends(d, mailboxId, 40, T0 - 10 * DAY);
    await seedSends(d, mailboxId, 60, T0 - DAY);
    await bounce(d, old[0].id, T0 - 9 * DAY, "soft");
    await bounce(d, old[1].id, T0 - 9 * DAY, "soft");
    expect((await runHealthCheck(d, ws, { mailboxId, nowMs: T0 })).bounce).toBe("none");
  });
});

describe("BP-13 complaint thresholds from spam-like replies (GC-E2, D470)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given 40 sends and 2 spam-like replies in 7 days Then the mailbox pauses; Given 1 opt-out in 30 sends Then nothing pauses (GC-E2)."
  it("below 100 sends: 2 spam-like replies in 7 days pause; 1 does not; an opt-out never counts", () => {
    expect(complaintAction({ sends30d: 40, spamLike30d: 2, spamLike7d: 2 }).action).toBe("pause_mailbox");
    expect(complaintAction({ sends30d: 40, spamLike30d: 1, spamLike7d: 1 }).action).toBe("none");
    expect(complaintAction({ sends30d: 40, spamLike30d: 2, spamLike7d: 1 }).action).toBe("none"); // one is older than 7 days
    expect(optOutAction({ sends: 30, optOuts: 1 })).toBe("none");
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given 500 sends in 30 days and 1 spam-like reply (0.2%) Then the mailbox pauses; Given 300 sends and 1 (0.33%) Then every mailbox on that domain halts; Given 1,100 sends and 1 (0.09%) Then nothing pauses (GC-E2)."
  it("with ≥100 sends in 30 days: 0.2% pauses, 0.33% halts the domain, 0.09% does nothing", () => {
    expect(complaintAction({ sends30d: 500, spamLike30d: 1, spamLike7d: 0 }).action).toBe("pause_mailbox");
    expect(complaintAction({ sends30d: 300, spamLike30d: 1, spamLike7d: 0 }).action).toBe("halt_domain");
    expect(complaintAction({ sends30d: 1100, spamLike30d: 1, spamLike7d: 1 }).action).toBe("none");
    expect(complaintAction({ sends30d: 1000, spamLike30d: 1, spamLike7d: 0 }).action).toBe("pause_mailbox"); // exactly 0.1%
    expect(complaintAction({ sends30d: 1000, spamLike30d: 3, spamLike7d: 0 }).action).toBe("halt_domain"); // exactly 0.3%
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "opt-out rate >5% over 100 sends alerts only."
  it("opt-out rate above 5% over 100 sends alerts only; exactly 5% or under 100 sends does nothing", () => {
    expect(optOutAction({ sends: 100, optOuts: 6 })).toBe("alert");
    expect(optOutAction({ sends: 100, optOuts: 5 })).toBe("none");
    expect(optOutAction({ sends: 99, optOuts: 20 })).toBe("none");
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "with ≥100 sends in 30 days spam-like ≥0.1% pauses the mailbox and ≥0.3% halts every mailbox on that domain (lifted only by the Owner after the checklist);"
  it("a domain halt pauses every mailbox on that domain and sets halted_at; a mailbox on another domain is untouched", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const a = await seedMailbox(d, { address: "avery@lane-labs.example" });
    const b = (await seedMailbox(d, { address: "sam@lane-labs.example", cleanDays: 9, dailyCap: 25 })).mailboxId; // D472: no `provider` column; seeded with the real mailbox columns
    const other = await seedMailbox(d, { address: "avery@other-labs.example" });
    await applyHealthAction(d, ws, { mailboxId: a.mailboxId, action: "halt_domain", metric: "complaint", nowMs: T0 });
    const rows = await d.query<{ id: string; paused_reason: string | null }>("select id, paused_reason from mailboxes");
    const by = Object.fromEntries(rows.rows.map((r) => [r.id, r.paused_reason]));
    expect(by[a.mailboxId]).toBe("health");
    expect(by[b]).toBe("health");
    expect(by[other.mailboxId]).toBeNull();
    expect((await d.query<{ halted_at: string | null }>("select halted_at from sending_domains where id = $1", [a.domainId])).rows[0].halted_at).not.toBeNull();
    expect(await count(d, "select 1 from health_events where action = 'halt'")).toBe(1);
  });
});

describe("BP-13 only the Owner resumes, after the checklist; ramp restarts (F-S4-11, GC-E3)", () => {
  async function paused() {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const { mailboxId } = await seedMailbox(d, { cleanDays: 12, dailyCap: 30 });
    await applyHealthAction(d, ws, { mailboxId, action: "pause_mailbox", metric: "bounce", nowMs: T0 });
    return { d, ws, mailboxId };
  }
  const pausedReason = async (d: Db, id: string) => (await d.query<{ paused_reason: string | null }>("select paused_reason from mailboxes where id = $1", [id])).rows[0].paused_reason;

  // @spec: prompts/BP-13-optout-suppression-health.md "Given a health pause When a job or agent tries to resume it Then it is refused; only the Owner's click after the checklist resumes (F-S4-11)."
  it("a job or an agent cannot resume a health pause, even with the checklist", async () => {
    const { d, ws, mailboxId } = await paused();
    for (const actorKind of ["job", "agent"] as const) {
      const r = await resumeAfterHealth(d, { ws, role: "owner", actorId: null, actorKind }, { mailboxId, checklist: allChecked() }, T0 + HOUR);
      expect(r.ok).toBe(false);
    }
    expect(await pausedReason(d, mailboxId)).toBe("health");
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| HEALTH.resume |"
  it("the Owner without the full checklist is refused; another role is refused", async () => {
    const { d, ws, mailboxId } = await paused();
    expect(HEALTH_RESUME_CHECKLIST.length).toBeGreaterThan(0);
    const partial = await resumeAfterHealth(d, { ws, role: "owner", actorId: null, actorKind: "user" }, { mailboxId, checklist: allChecked().slice(1) }, T0 + HOUR);
    expect(partial.ok).toBe(false);
    const admin = await resumeAfterHealth(d, { ws, role: "admin", actorId: null, actorKind: "user" }, { mailboxId, checklist: allChecked() }, T0 + HOUR);
    expect(admin.ok).toBe(false);
    expect(await pausedReason(d, mailboxId)).toBe("health");
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Owner-only resume after a checklist, ramp restart."
  it("the Owner's resume after the checklist lifts the pause and restarts the ramp at 10; health_events and audit rows", async () => {
    const { d, ws, mailboxId } = await paused();
    const audit0 = await count(d, "select 1 from audit_log");
    const r = await resumeAfterHealth(d, { ws, role: "owner", actorId: null, actorKind: "user" }, { mailboxId, checklist: allChecked() }, T0 + HOUR);
    expect(r.ok).toBe(true);
    const m = await d.query<{ paused_reason: string | null; daily_cap: number; clean_days: number }>("select paused_reason, daily_cap, clean_days from mailboxes where id = $1", [mailboxId]);
    expect(m.rows[0].paused_reason).toBeNull();
    expect(Number(m.rows[0].daily_cap)).toBeLessThanOrEqual(10);
    expect(Number(m.rows[0].clean_days)).toBe(0);
    expect(await count(d, "select 1 from health_events where action = 'resume'")).toBe(1);
    expect(await count(d, "select 1 from audit_log")).toBeGreaterThan(audit0);
  });
});
