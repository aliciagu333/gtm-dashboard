// BP-12a tests-first (tests-ahead draft, D451): caps, ramp, domain counting, no rotation,
// lower-only edits, manual Mark sent through the caps, and carry-over of work (GC-B1, B2, B3,
// B4, GC-J5, F-S4-01, F-S4-04).
//
// Module API these tests fix (BP-12a):
//   @/lib/send/caps   RAMP = { start: 10, step: 5, everyDays: 3, max: 30 }
//                     rampCap(cleanDays) -> number                       min(30, 10 + 5·⌊cleanDays/3⌋)
//                     mailboxCap(db, mailboxId) -> number                min(daily_cap, rampCap(clean_days))
//                     capDay(nowMs, zone) -> "YYYY-MM-DD"                the mailbox's local day the counters use
//                     reserveSlot(db, { mailboxId, nowMs }) -> { ok: true; day } | { ok: false; scope: "mailbox" | "domain"; reason }
//                     releaseSlot(db, { mailboxId, day }) -> void
//                     lowerDailyCap(db, ctx, { mailboxId, cap, idempotencyId }) -> ActionResult   (audit "send.cap.lower")
//                     carryOverPlan(db, { ws, mailboxId, nowMs }) -> { carried: string[]; newDrafts: number }
//   @/lib/send/dispatch  sendStep(db, { stepId }, deps) -> BP-03e SendOutcome | { result: "held"; check: GateCheck; reason }
//   Counter scope ids: the mailbox id, and the lower-case sending domain (D451).
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, getCount, addMailbox, setRamp, TODAY, TOMORROW, FOUNDER_DOMAIN, HOUR, type GateWorld } from "../support/gate";
import { seedOutreach, ownerCtx, idem, auditCount, stepStatus, type StepSeed } from "../support/outreach";
import { RAMP, rampCap, mailboxCap, capDay, reserveSlot, releaseSlot, lowerDailyCap, carryOverPlan } from "@/lib/send/caps";
import { canSend, GATE_REASONS } from "@/lib/send/gate";
import { sendStep } from "@/lib/send/dispatch";
import { copyEmail, markSent } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

const firstOnly = (n: number): StepSeed[] => Array.from({ length: n }, (_, i) => ({ channel: "email" as const, dayOffset: 0, person: i }));
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ email: i === 0 ? "dana@example.com" : i === 1 ? "lee@example.com" : `p${i}@example.com` }));

describe("BP-12a ramp (GC-B1, CC-04)", () => {
  it("starts at 10 and adds 5 every 3 clean days up to 30", () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "It starts at 10 and adds 5 every 3 clean days."
    expect(RAMP).toEqual({ start: 10, step: 5, everyDays: 3, max: 30 });
    expect([0, 1, 2, 3, 5, 6, 9, 11, 12, 13, 100].map(rampCap)).toEqual([10, 10, 10, 15, 15, 20, 25, 25, 30, 30, 30]);
  });

  it("day 1: send #11 waits at the cap check, and nothing reaches Gmail", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Day 1 of a mailbox: send #11 waits"
    w = await gateWorld();
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(10);
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 10);
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(r).toMatchObject({ result: "held", check: "cap" });
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(10);
  });

  it("day 1: send #10 goes, and counts once on the mailbox and once on the domain", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "`reserve_and_send()`: atomic mailbox and domain counters"
    w = await gateWorld();
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 9);
    await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 9);
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    expect(w.rig.fake.sendCount()).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(10);
    expect(await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(10);
  });

  it("a mailbox at 30 for the day (Gmail and manual sends counted together): send #31 waits", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "a mailbox at 30 for the day (Gmail and manual together): #31 waits (GC-B1, F-S4-04)"
    w = await gateWorld();
    await setRamp(w.rig, 12);
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(30);
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 30);
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "cap" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });

  it("the counters use the mailbox's own day, not UTC's", () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "GC-J5: the daily cap carries no unused sends over"
    // 2026-12-08 05:00Z is still 2026-12-07 (21:00) in Los Angeles.
    expect(capDay(Date.parse("2026-12-08T05:00:00Z"), "America/Los_Angeles")).toBe(TODAY);
    expect(capDay(Date.parse("2026-12-08T08:00:00Z"), "America/Los_Angeles")).toBe(TOMORROW);
  });

  it("a health pause restarts the ramp at 10 (GC-B1, GC-B3)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "A health pause restarts the ramp at 10 (GC-B1, GC-B3)."
    w = await gateWorld();
    await setRamp(w.rig, 12);
    await w.rig.db.raw.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'domain', $2, 'complaint_rate', 0.002, 'pause')", [
      w.rig.ws,
      FOUNDER_DOMAIN,
    ]);
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(10);
  });
});

describe("BP-12a every email counts, LinkedIn does not (GC-B2)", () => {
  it("29 sends and 1 reply today: a follow-up that is due waits", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "29 sends and 1 reply today: a due follow-up waits (GC-B2)."
    w = await gateWorld();
    await setRamp(w.rig, 12);
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 29);
    // The approved reply is an email like any other: it takes the 30th slot.
    const reply = await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: w.rig.clock.now });
    expect(reply).toEqual({ ok: true, day: TODAY });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "cap" });
  });

  it("a LinkedIn step never takes an email slot", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "GC-B2: every email counts (first touches, follow-ups, replies, manual \"Mark sent\"). LinkedIn does not."
    w = await gateWorld({ steps: [{ channel: "linkedin_connect_note", dayOffset: 0 }, { channel: "email", dayOffset: 0 }] });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 9);
    const li = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(li).not.toMatchObject({ check: "cap" });
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(9);
  });
});

describe("BP-12a manual Mark sent passes the same caps (F-S4-01, JOB-41, JOB-42)", () => {
  it("day 1 on the manual path with 10 marked sent: Mark sent on #11 is refused with \"Today's limit reached, send tomorrow\"", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Manual-path mailbox on day 1 with 10 items marked sent: \"Mark sent\" on #11 is refused with \"Today's limit reached, send tomorrow\" (F-S4-01, JOB-41)."
    w = await gateWorld({ people: people(2), steps: firstOnly(2) });
    const ctx = await ownerCtx(w.rig.db);
    expect((await chooseSendMode(w.rig.db, ctx, { mode: "manual", idempotencyId: idem("mode") })).ok).toBe(true);
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 9);
    await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 9);
    const now = w.rig.clock.now;
    expect((await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: now })).ok).toBe(true);
    expect((await markSent(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: now })).ok).toBe(true);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(10);
    expect(await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(10);

    await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("copy"), nowMs: now });
    const before = await stepStatus(w.rig.db, w.o.steps[1].id);
    const r = await markSent(w.rig.db, ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("sent"), nowMs: now });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe("Today's limit reached, send tomorrow");
    expect(await stepStatus(w.rig.db, w.o.steps[1].id)).toBe(before);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(10);
  });
});

describe("BP-12a domain counting and no rotation (GC-B3, GC-B4, GC-J5, F-S4-19)", () => {
  it("a second mailbox on the same domain starts its own ramp at 10", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "A second mailbox on the same domain on its day 1 has cap 10"
    w = await gateWorld();
    await setRamp(w.rig, 12);
    const second = await addMailbox(w.rig, "sam@example.com");
    expect(await mailboxCap(w.rig.db, second)).toBe(10);
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(30);
  });

  it("two mailboxes on one domain at 15 each: send #31 on the domain waits", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "two mailboxes on one domain at 15 each: send #31 on the domain waits (GC-B3, GC-J5)."
    w = await gateWorld();
    await setRamp(w.rig, 12);
    const second = await addMailbox(w.rig, "sam@example.com", { cleanDays: 12 });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 15);
    await setCount(w.rig, "mailbox", second, TODAY, 15);
    await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 30);
    expect(await reserveSlot(w.rig.db, { mailboxId: second, nowMs: w.rig.clock.now })).toMatchObject({ ok: false, scope: "domain" });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "cap" });
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(15);
  });

  it("a domain cap set lower than 30 is the domain's limit", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "GC-B3: volume is also counted per sending domain."
    w = await gateWorld();
    await w.rig.db.raw.query("update sending_domains set daily_cap = 5 where domain = $1", [FOUNDER_DOMAIN]);
    await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 5);
    expect(await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: w.rig.clock.now })).toMatchObject({ ok: false, scope: "domain" });
  });

  it("mailbox A at its cap: its item waits and is never sent from mailbox B", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Mailbox A at its cap: its item is never sent from mailbox B (GC-B4)."
    w = await gateWorld();
    const b = await addMailbox(w.rig, "sam@example.com", { cleanDays: 12 });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 10);
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "cap" });
    const fromB = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where mailbox_id = $1", [b]);
    expect(fromB.rows[0].n).toBe(0);
    expect(await getCount(w.rig, "mailbox", b, TODAY)).toBe(0);
    expect(w.rig.fake.sendCount()).toBe(0);
    const pinned = await w.rig.db.query<{ m: string }>("select mailbox_id as m from sequences where id = $1", [w.o.sequenceId]);
    expect(pinned.rows[0].m).toBe(w.rig.mailboxId);
  });

  it("a sequence with no mailbox pinned is held, never given one at send time", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "GC-B4: no rotation. A sequence is pinned to one mailbox; if it is capped or paused, items wait."
    w = await gateWorld();
    await w.rig.db.raw.query("update sequences set mailbox_id = null where id = $1", [w.o.sequenceId]);
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });

  it("a domain pause stops every mailbox on it, like the halt flag", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "A domain halt flag stops every mailbox on it within one cycle (F-S4-19)."
    w = await gateWorld();
    const b = await addMailbox(w.rig, "sam@example.com");
    const o2 = await seedOutreach(w.rig.db, { approve: true, mailboxId: b, company: "Beta", domain: "beta.example", people: [{ email: "lee@example.com" }] });
    await w.rig.db.raw.query("update sending_domains set paused_at = now() where domain = $1", [FOUNDER_DOMAIN]);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "domain" });
    expect(await canSend(w.rig.db, { stepId: o2.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "domain" });
  });
});

describe("BP-12a the daily limit is lower-only (SEND.cap.lower)", () => {
  it("lowering saves the new limit with an audit row", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "lower-only edits"
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    const r = await lowerDailyCap(w.rig.db, ctx, { mailboxId: w.rig.mailboxId, cap: 6, idempotencyId: idem("cap") });
    expect(r.ok).toBe(true);
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(6);
    expect(await auditCount(w.rig.db, "send.cap.lower")).toBe(1);
  });

  it("above the ramp or above 30 is refused with the reason, and nothing changes", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "above the ramp or 30 is refused with the reason"
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    for (const cap of [11, 31, -1]) {
      const r = await lowerDailyCap(w.rig.db, ctx, { mailboxId: w.rig.mailboxId, cap, idempotencyId: idem("cap") });
      expect({ cap, ok: r.ok }).toEqual({ cap, ok: false });
      if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
    }
    expect(await mailboxCap(w.rig.db, w.rig.mailboxId)).toBe(10);
    expect(await auditCount(w.rig.db, "send.cap.lower")).toBe(0);
  });
});

describe("BP-12a carry-over of work, never of cap (F-S4-04, GC-J5)", () => {
  it("5 approved items that missed today's cap go first tomorrow, and tomorrow's queue offers 5 fewer new drafts", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "5 approved items that missed today's cap go first tomorrow, and tomorrow's review queue offers 5 fewer new drafts; unused cap is never added to tomorrow (F-S4-04)."
    w = await gateWorld({ people: people(5), steps: firstOnly(5) });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 10);
    for (const s of w.o.steps) expect(await canSend(w.rig.db, { stepId: s.id }, w.deps())).toMatchObject({ ok: false, check: "cap" });
    const tomorrow = w.rig.clock.now + 24 * HOUR;
    const plan = await carryOverPlan(w.rig.db, { ws: w.rig.ws, mailboxId: w.rig.mailboxId, nowMs: tomorrow });
    expect([...plan.carried].sort()).toEqual(w.o.steps.map((s) => s.id).sort());
    expect(plan.newDrafts).toBe(10 - 5);
  });

  it("unused cap is never added to tomorrow", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "GC-J5: the daily cap carries no unused sends over"
    w = await gateWorld();
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 4);
    const tomorrow = w.rig.clock.now + 24 * HOUR;
    const plan = await carryOverPlan(w.rig.db, { ws: w.rig.ws, mailboxId: w.rig.mailboxId, nowMs: tomorrow });
    expect(plan.newDrafts).toBe(10);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TOMORROW)).toBe(0);
    const slots: boolean[] = [];
    for (let i = 0; i < 12; i++) slots.push((await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: tomorrow })).ok);
    expect(slots.filter(Boolean).length).toBe(10);
  });

  it("a released reservation gives the slot back exactly once", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "a reservation with no send is released"
    w = await gateWorld();
    const r = await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: w.rig.clock.now });
    expect(r).toEqual({ ok: true, day: TODAY });
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
    await releaseSlot(w.rig.db, { mailboxId: w.rig.mailboxId, day: TODAY });
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
    expect(await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(0);
  });

  it("the cap reason is the plain daily-limit sentence", () => {
    // @spec: docs/design/UI_COPY.md "daily limit"
    expect(GATE_REASONS.cap).toMatch(/daily limit/i);
  });
});
