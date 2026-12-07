// BP-12b tests-first (tests-ahead draft, D461): pause and the kill switch (F-S4-10, GC-I2),
// read from the primary database and effective within 1 minute; the pause from a device without
// the sending lock through the add-only Drive pause file (D460); the status strip and
// "What sends next".
//
// Module API these tests fix (BP-12b):
//   @/lib/send/controls    pauseWorkspace(db, ctx, { idempotencyId, nowMs }) / resumeWorkspace(...)      audit "send.pause" / "send.resume"
//                          pauseMailbox(db, ctx, { mailboxId, idempotencyId, nowMs }) / resumeMailbox(...)
//                          statusStrip(db, { ws, nowMs, operator }) -> { state: "sending" | "paused" | "stopped" | "idle"; text }
//                          whatSendsNext(db, { ws, nowMs }) -> { next: Array<{ stepId; atMs; person; mailbox }>; blocked: Array<{ stepId; reason }> }
//   @/lib/send/pause-file  PAUSE_POLL_MS = 30_000
//                          pauseFromOtherDevice(db, ctx, { drive, holderName, scope: "workspace" | "mailbox"; mailboxId?, idempotencyId, nowMs })
//                            -> ActionResult<{ message }>  ("Paused — {device} confirms within a minute"; Drive down: "Couldn't reach Drive — open {device} and pause there")
//                          applyPauseFile(db, { drive, nowMs }) -> { applied: number }   (the sending device; runSchedulerTick also reads it before every send when deps.drive is set)
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, DEVICE, ALLOWLIST, T0, type GateWorld } from "../support/sched";
import { OPERATOR_OFF } from "../support/gate";
import { snapshot, reopen, type Db } from "../support/db";
import { memoryDrive } from "../support/backup";
import { ownerCtx, idem, auditCount, stepStatus } from "../support/outreach";
import { scheduleApproved, runSchedulerTick } from "@/lib/schedule/scheduler";
import { pauseWorkspace, resumeWorkspace, pauseMailbox, statusStrip, whatSendsNext } from "@/lib/send/controls";
import { pauseFromOtherDevice, applyPauseFile, PAUSE_POLL_MS } from "@/lib/send/pause-file";

let w: GateWorld | null = null;
let other: Db | null = null;
afterEach(async () => {
  await other?.close();
  await w?.rig.db.close();
  other = null;
  w = null;
});

const TEN = Array.from({ length: 10 }, (_, i) => (i === 0 ? "dana@example.com" : i === 1 ? "lee@example.com" : `p${i}@example.com`));

/** 10 first touches due over the next minute (one every 6 s), all to allowed test addresses. */
async function tenDue(): Promise<GateWorld> {
  const x = await zoneWorld("America/Los_Angeles", null, {
    people: TEN.map((email) => ({ email, timeZone: "America/Los_Angeles" })),
    steps: TEN.map((_, i) => ({ channel: "email" as const, dayOffset: 0, person: i })),
  });
  await x.rig.db.raw.query("update mailboxes set clean_days = 12, daily_cap = 30");
  for (const [i, s] of x.o.steps.entries()) {
    await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [s.id, x.rig.clock.now + i * 6000]);
  }
  return x;
}

async function runMinute(x: GateWorld, extra: Record<string, unknown> = {}): Promise<void> {
  for (let t = 0; t <= 60_000; t += 6000) {
    await runSchedulerTick(x.rig.db, { ...x.deps({ nowMs: x.rig.clock.now }), allowlist: [...ALLOWLIST, ...TEN], ...extra });
    x.rig.clock.now += 6000;
  }
}

describe("BP-12b kill switch at every level (GC-I2)", () => {
  for (const level of ["operator", "workspace", "mailbox"] as const) {
    it(`10 sends scheduled, kill switch at ${level} level: 0 sends in the next minute`, async () => {
      // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given 10 sends scheduled When the kill switch is set at operator, workspace or mailbox level Then 0 sends happen in the next minute (GC-I2)."
      w = await tenDue();
      if (level === "workspace") await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
      if (level === "mailbox") await w.rig.db.raw.query("update mailboxes set paused_reason = 'kill'");
      await runMinute(w, level === "operator" ? { operator: OPERATOR_OFF(w.rig.clock.now) } : {});
      expect(w.rig.fake.sendCount()).toBe(0);
    });
  }

  it("without a kill switch the same 10 go out one at a time", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "one at a time"
    w = await tenDue();
    await runMinute(w);
    expect(w.rig.fake.sendCount()).toBe(10);
  });
});

describe("BP-12b pause (F-S4-10, DB-47, UI-54)", () => {
  it("a step due in 30 seconds does not send after Pause, and the strip says Paused, never Sending", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a step due in 30 seconds When the Owner presses \"Pause sending\" Then it does not send, and within 1 minute every screen shows Paused, never \"Sending\" (F-S4-10)."
    w = await zoneWorld("America/Los_Angeles");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now + 30_000]);
    const ctx = await ownerCtx(w.rig.db);
    expect((await pauseWorkspace(w.rig.db, ctx, { idempotencyId: idem("pause"), nowMs: w.rig.clock.now })).ok).toBe(true);
    expect(await auditCount(w.rig.db, "send.pause")).toBe(1);
    w.rig.clock.now += 30_000;
    await runSchedulerTick(w.rig.db, w.deps());
    w.rig.clock.now += 30_000;
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("blocked");
    const strip = await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: w.deps().operator });
    expect(strip.state).toBe("paused");
    expect(strip.text).toMatch(/paused/i);
    // "Sending paused" is the Blockers heading; the state word "Sending" alone never shows.
    expect(strip.text.replace(/sending paused/i, "")).not.toMatch(/\bsending\b/i);
  });

  it("resume after a person's pause sends again; a health pause refuses resume with the checklist reason", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Health pause: \"Only {Owner} can resume, after the checklist\""
    w = await zoneWorld("America/Los_Angeles");
    const ctx = await ownerCtx(w.rig.db);
    await pauseWorkspace(w.rig.db, ctx, { idempotencyId: idem("pause"), nowMs: w.rig.clock.now });
    expect((await resumeWorkspace(w.rig.db, ctx, { idempotencyId: idem("resume"), nowMs: w.rig.clock.now })).ok).toBe(true);
    const ws = await w.rig.db.query<{ p: unknown }>("select paused_at as p from workspaces");
    expect(ws.rows[0].p).toBeNull();
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'health'");
    const r = await resumeWorkspace(w.rig.db, ctx, { idempotencyId: idem("resume"), nowMs: w.rig.clock.now });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/can resume, after the checklist/);
  });

  it("pausing one mailbox stops its steps and records the reason", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Pause (F-S4-10) for the workspace and each mailbox, effective within 1 minute"
    w = await zoneWorld("America/Los_Angeles");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now]);
    const ctx = await ownerCtx(w.rig.db);
    expect((await pauseMailbox(w.rig.db, ctx, { mailboxId: w.rig.mailboxId, idempotencyId: idem("pm"), nowMs: w.rig.clock.now })).ok).toBe(true);
    const m = await w.rig.db.query<{ r: string }>("select paused_reason as r from mailboxes where id = $1", [w.rig.mailboxId]);
    expect(m.rows[0].r).toBe("owner");
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});

describe("BP-12b pause from a device without the sending lock (D460, DB-114)", () => {
  it("device B presses Pause; device A stops within 1 minute; neither shows Sending", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given two devices where device B holds no sending lock When the Owner presses \"Pause sending\" on B Then device A stops sending within 1 minute and neither device shows \"Sending\" (F-S4-10, DB-114)."
    w = await tenDue();
    const drive = memoryDrive();
    other = await reopen(await snapshot(w.rig.db));
    const ctxB = await ownerCtx(other);
    const r = await pauseFromOtherDevice(other, ctxB, { drive: drive.transport, holderName: DEVICE, scope: "workspace", idempotencyId: idem("xpause"), nowMs: w.rig.clock.now });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data?.message).toBe(`Paused — ${DEVICE} confirms within a minute`);
    expect(PAUSE_POLL_MS).toBe(30_000);
    // Device B never writes its own database's pause (it is read-only); the file carries it.
    const sentBefore = w.rig.fake.sendCount();
    await runMinute(w, { drive: drive.transport });
    expect(w.rig.fake.sendCount() - sentBefore).toBeLessThanOrEqual(1);
    const p = await w.rig.db.query<{ p: unknown }>("select paused_at as p from workspaces");
    expect(p.rows[0].p).not.toBeNull();
    for (const db of [w.rig.db, other]) {
      const s = await statusStrip(db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: w.deps().operator });
      expect(s.state).not.toBe("sending");
      expect(s.text.replace(/sending paused/i, "")).not.toMatch(/\bsending\b/i);
    }
  });

  it("the sending device applies the file on its 30-second read even with nothing due", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "the sending device re-reads that file every 30 seconds and before every send, applies it, and only it clears it"
    w = await zoneWorld("America/Los_Angeles");
    const drive = memoryDrive();
    other = await reopen(await snapshot(w.rig.db));
    await pauseFromOtherDevice(other, await ownerCtx(other), { drive: drive.transport, holderName: DEVICE, scope: "workspace", idempotencyId: idem("x"), nowMs: T0 });
    expect((await applyPauseFile(w.rig.db, { drive: drive.transport, nowMs: T0 + PAUSE_POLL_MS })).applied).toBe(1);
    expect((await applyPauseFile(w.rig.db, { drive: drive.transport, nowMs: T0 + 2 * PAUSE_POLL_MS })).applied).toBe(0);
  });

  it("Drive unreachable: B is told to pause on the sending device", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Drive unreachable: \"Couldn't reach Drive — open {device} and pause there\""
    w = await zoneWorld("America/Los_Angeles");
    other = await reopen(await snapshot(w.rig.db));
    const down = () => {
      throw new TypeError("Failed to fetch");
    };
    const r = await pauseFromOtherDevice(other, await ownerCtx(other), { drive: down, holderName: DEVICE, scope: "workspace", idempotencyId: idem("x"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe(`Couldn't reach Drive — open ${DEVICE} and pause there`);
  });
});

describe("BP-12b status strip and What sends next", () => {
  it("while sending, the strip reads \"x of y sends today · Next send hh:mm\" and What sends next lists time, person and mailbox", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "status strip \"6 of 15 sends today · Next send 10:40\" and \"What sends next\""
    w = await tenDue();
    await runSchedulerTick(w.rig.db, { ...w.deps(), allowlist: [...ALLOWLIST, ...TEN] });
    const s = await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: w.deps().operator });
    expect(s.state).toBe("sending");
    expect(s.text).toMatch(/^\d+ of \d+ sends today · Next send \d{1,2}:\d{2}/);
    const n = await whatSendsNext(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now });
    expect(n.next.length).toBeGreaterThan(0);
    expect(n.next[0]).toMatchObject({ person: expect.any(String), mailbox: expect.any(String), atMs: expect.any(Number) });
    for (let k = 1; k < n.next.length; k++) expect(n.next[k].atMs).toBeGreaterThanOrEqual(n.next[k - 1].atMs);
  });

  it("with the operator flag off, the strip says the operator stopped sending", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Every open app shows \"Sending stopped by the operator\" at its next session check"
    w = await zoneWorld("America/Los_Angeles");
    const s = await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: OPERATOR_OFF(w.rig.clock.now) });
    expect(s.state).toBe("stopped");
    expect(s.text).toBe("Sending stopped by the operator");
  });

  it("nothing scheduled: What sends next is empty, blocked items carry reasons", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Next sends with time, person and mailbox; blocked items with reasons"
    w = await zoneWorld(null, null);
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    const n = await whatSendsNext(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now });
    expect(n.next).toEqual([]);
    for (const b of n.blocked) expect(b.reason.length).toBeGreaterThan(0);
  });
});
