// BP-12b tests-first (tests-ahead draft, D461): the scheduler tick in the leader tab, step
// states in plain words, sequences (F-S4-13), stop rules (F-S4-15, GC-C1), unclear sends (D460),
// the Account guard approved → in_sequence (D169, D460), send confirmation and Undo (F-S4-03).
//
// Module API these tests fix (BP-12b):
//   @/lib/schedule/scheduler  scheduleApproved(db, { ws, nowMs, seed? }) (see bp-12b-window)
//                             runSchedulerTick(db, deps) -> { sent: number; held: number; cancelled: number }
//                               deps = BP-12a's sendStep deps (tests/support/gate.ts GateDeps); sends due steps one at a time
//   @/lib/schedule/steps      stepWords(db, stepId) -> string        e.g. "Failed — not sent: <reason>"
//                             sequenceShape(channels: Channel[]) -> { ok: true } | { ok: false; reason }   (3–4 emails inside 4–7 touches)
//   @/lib/send/controls       sendConfirmation(db, { sequenceId, nowMs }) -> { recipient; firstSendAtMs; zone; mailbox; todayCount; cap; text }
//                             undoSend(db, ctx, { sequenceId, idempotencyId }) -> ActionResult           (audit "send.undo")
import { describe, it, expect, afterEach } from "vitest";
import { inDefaultWindow, zoneWorld, MIN, FOUNDER, type GateWorld } from "../support/sched";
import { ownerCtx, idem, stepStatus, accountStatus, auditCount } from "../support/outreach";
import { scheduleApproved, runSchedulerTick } from "@/lib/schedule/scheduler";
import { stepWords, sequenceShape } from "@/lib/schedule/steps";
import { sendConfirmation, undoSend } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

/** Put a step's scheduled time at `ms` (fixture: "it is due now"). */
async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

async function scheduledWorld(): Promise<GateWorld> {
  const x = await zoneWorld("America/Los_Angeles");
  await scheduleApproved(x.rig.db, { ws: x.rig.ws, nowMs: x.rig.clock.now, seed: 1 });
  await dueAt(x, x.o.steps[0].id, x.rig.clock.now);
  return x;
}

describe("BP-12b the tick sends what is due through the gate", () => {
  it("a due step is sent; a step not yet due is left alone", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Every email goes out in the recipient's working hours, one at a time, while the app is open in a send session, through BP-12a's canSend"
    w = await scheduledWorld();
    const r = await runSchedulerTick(w.rig.db, w.deps());
    expect(r.sent).toBe(1);
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("sent");
    expect(await stepStatus(w.rig.db, w.o.steps[1].id)).toBe("scheduled");
    expect(w.rig.fake.sendCount()).toBe(1);
  });

  it("with no send session nothing goes out; the step waits", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "due items wait for the next send session"
    w = await scheduledWorld();
    const r = await runSchedulerTick(w.rig.db, w.deps({ session: null }));
    expect(r.sent).toBe(0);
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(["scheduled", "blocked"]).toContain(await stepStatus(w.rig.db, w.o.steps[0].id));
  });
});

describe("BP-12b stop rules (F-S4-15, GC-C1)", () => {
  it("a reply arriving after approval cancels step 2 at its hand-off", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a reply arriving after approval When step 2's hand-off comes Then step 2 is cancelled (F-S4-15, GC-C1)"
    w = await scheduledWorld();
    await runSchedulerTick(w.rig.db, w.deps());
    w.rig.clock.now += 2 * MIN;
    w.rig.fake.deliver({ from: "dana@example.com", subject: "Re: Quick question about onboarding at Acme", body: "Thanks, not now.", atMs: w.rig.clock.now - 1000 });
    await dueAt(w, w.o.steps[1].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await stepStatus(w.rig.db, w.o.steps[1].id)).toBe("cancelled");
    expect(await stepStatus(w.rig.db, w.o.steps[2].id)).toBe("cancelled");
    expect(w.rig.fake.sendCount()).toBe(1);
  });

  it("Gmail's permanent error: the step shows \"Failed — not sent\" with the reason and is never retried", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given Gmail returns a permanent error (fault injected) Then the step shows \"Failed — not sent\" with the reason and is not retried (F-S4-15)"
    w = await scheduledWorld();
    w.rig.fake.failNext("messages.send", { status: 400, body: { error: { code: 400, message: "Invalid To header" } } });
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("failed_not_sent");
    const words = await stepWords(w.rig.db, w.o.steps[0].id);
    expect(words.startsWith("Failed — not sent")).toBe(true);
    expect(words.length).toBeGreaterThan("Failed — not sent".length + 3);
    const calls = w.rig.fake.callCount("messages.send");
    for (let i = 0; i < 3; i++) {
      w.rig.clock.now += 30_000;
      await runSchedulerTick(w.rig.db, w.deps());
    }
    expect(w.rig.fake.callCount("messages.send")).toBe(calls);
  });

  it("a step that ended send_unknown is not retried, and the account's later steps wait as blocked", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a step that ended send_unknown Then it is not retried and the account's later steps wait as blocked until the Owner decides on the card."
    w = await scheduledWorld();
    w.rig.fake.failNext("messages.send", { kind: "throw" });
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("send_unknown");
    await dueAt(w, w.o.steps[1].id, w.rig.clock.now);
    const calls = w.rig.fake.callCount("messages.send");
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(calls);
    expect(await stepStatus(w.rig.db, w.o.steps[1].id)).toBe("blocked");
    expect(await stepStatus(w.rig.db, w.o.steps[2].id)).toBe("blocked");
  });
});

describe("BP-12b sequences (F-S4-13, F-S2-13, GC-A2)", () => {
  it("a sequence is 3–4 emails inside 4–7 touches", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "3–4 emails inside 4–7 touches from the stage template"
    const E = "email" as const;
    const L = "linkedin_message" as const;
    expect(sequenceShape([E, L, E, L, E])).toEqual({ ok: true });
    expect(sequenceShape([E, L, E, E, L, E, L])).toEqual({ ok: true });
    expect(sequenceShape([E, E, E]).ok).toBe(false); // 3 touches
    expect(sequenceShape([E, E, L, L]).ok).toBe(false); // 2 emails
    expect(sequenceShape([E, E, E, E, E, L]).ok).toBe(false); // 5 emails
    expect(sequenceShape([E, L, E, L, E, L, L, L]).ok).toBe(false); // 8 touches
  });

  it("none unapproved: a step that is only ready is never scheduled or sent", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given an approved sequence When it runs Then 3–4 emails inside 4–7 touches go out, none unapproved, and an edit blocks the unsent steps (F-S4-13)"
    w = await zoneWorld("America/Los_Angeles", null, { approve: false });
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    expect(r.scheduled).toEqual([]);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
  });

  it("an edit after approval blocks the unsent steps; they are not sent", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "an edit after approval blocks unsent steps (GC-A2 re-test)"
    w = await scheduledWorld();
    await runSchedulerTick(w.rig.db, w.deps());
    await w.rig.db.raw.query("update message_bodies set body = body || ' Edited.' where step_id = $1", [w.o.steps[1].id]);
    w.rig.clock.now += MIN;
    await dueAt(w, w.o.steps[1].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await stepStatus(w.rig.db, w.o.steps[1].id)).toBe("blocked");
    expect(w.rig.fake.sendCount()).toBe(1);
  });

  it("a person who already had a first touch never gets a second one", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a person who already has a first touch sent When another sequence is approved for them Then no second first touch is scheduled (F-S2-13)."
    w = await zoneWorld("America/Los_Angeles");
    await w.rig.db.raw.query(
      `insert into sends (workspace_id, mailbox_id, person_id, kind, status, send_key, message_id, recipient, sent_at)
       values ($1, $2, $3, 'first_touch', 'sent', 'earlier:1', '<earlier-1@example.com>', 'dana@example.com', now() - interval '120 days')`,
      [w.rig.ws, w.rig.mailboxId, w.o.people[0].id],
    );
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    expect(r.scheduled).not.toContain(w.o.steps[0].id);
    expect(r.waiting.find((x) => x.stepId === w!.o.steps[0].id)?.reason).toMatch(/first/i);
  });
});

describe("BP-12b Account guard approved → in_sequence (DATA_MODEL §4, D169, D460)", () => {
  it("moves exactly once, when the first email is sent, and not before", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given an approved account When its first step reaches sent (email) or marked_sent (LinkedIn) Then the account moves to in_sequence exactly once, and not before"
    w = await scheduledWorld();
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("approved");
    let refused = false;
    try {
      await w.rig.db.raw.query("update accounts set status = 'in_sequence' where id = $1", [w.o.accountId]);
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("in_sequence");
    w.rig.clock.now += MIN;
    await dueAt(w, w.o.steps[1].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("in_sequence");
  });

  it("a LinkedIn first step reaching marked_sent moves it too", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "this prompt tests both through the guard"
    w = await zoneWorld("America/Los_Angeles", null, { steps: [{ channel: "linkedin_connect_note", dayOffset: 0 }, { channel: "email", dayOffset: 2 }] });
    await w.rig.db.raw.query("update sequence_steps set status = 'to_paste' where id = $1", [w.o.steps[0].id]);
    await w.rig.db.raw.query("update sequence_steps set status = 'pasted' where id = $1", [w.o.steps[0].id]);
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("approved");
    await w.rig.db.raw.query("update sequence_steps set status = 'marked_sent', sent_at = now() where id = $1", [w.o.steps[0].id]);
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("in_sequence");
  });

  it("Undo before the first send returns the account to awaiting_owner and the steps to ready", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given Undo before the first send Then it returns to awaiting_owner (DATA_MODEL §4, D169)."
    w = await scheduledWorld();
    const ctx = await ownerCtx(w.rig.db);
    const r = await undoSend(w.rig.db, ctx, { sequenceId: w.o.sequenceId, idempotencyId: idem("undo") });
    expect(r.ok).toBe(true);
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("awaiting_owner");
    for (const s of w.o.steps) expect(await stepStatus(w.rig.db, s.id)).toBe("ready");
    expect(await auditCount(w.rig.db, "send.undo")).toBe(1);
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
  });

  it("after the first send, Undo is refused: \"Already sent — it can't be recalled\"", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "First email already sent: \"Already sent — it can't be recalled\""
    w = await scheduledWorld();
    await runSchedulerTick(w.rig.db, w.deps());
    const ctx = await ownerCtx(w.rig.db);
    const r = await undoSend(w.rig.db, ctx, { sequenceId: w.o.sequenceId, idempotencyId: idem("undo") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe("Already sent — it can't be recalled");
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("in_sequence");
  });
});

describe("BP-12b send confirmation (F-S4-03)", () => {
  it("shows recipient, first send time in their hours, mailbox and today x of cap", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given an approval Then the confirmation shows recipient, first send time in their hours, mailbox and \"today x of cap\", and Undo works until the first send (F-S4-03)."
    w = await zoneWorld("Europe/London");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    const c = await sendConfirmation(w.rig.db, { sequenceId: w.o.sequenceId, nowMs: w.rig.clock.now });
    expect(c.recipient).toBe("dana@example.com");
    expect(c.zone).toBe("Europe/London");
    expect(inDefaultWindow(c.firstSendAtMs, "Europe/London")).toBe(true);
    expect(c.mailbox).toBe(FOUNDER);
    expect({ todayCount: c.todayCount, cap: c.cap }).toEqual({ todayCount: 0, cap: 10 });
    expect(c.text).toMatch(/today 0 of 10/i);
    expect(c.text).not.toMatch(/recall/i);
  });
});
