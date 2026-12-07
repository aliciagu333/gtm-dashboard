// BP-12b tests-first (tests-ahead draft, D461): recipient working hours (GC-B5, F-S4-15).
// Window Mon–Fri 08:00–18:00 in the recipient's IANA zone; the person's zone from a sourced fact,
// else the account HQ's zone, else the step waits and asks (the prompt's order; D461 notes that
// this overrides JOB-31's Owner-zone fallback). Random spacing never breaks the cap or the window.
//
// Module API these tests fix (BP-12b):
//   @/lib/schedule/window     WORK_HOURS = { start: 8, end: 18 }; validZone(zone) -> boolean
//                             inWindow(ms, zone, weekend?: number[]) -> boolean
//                             nextWindowStart(nowMs, zone, weekend?: number[]) -> number   (≥ nowMs, inside the window)
//                             weekendFor(country: string | null) -> number[]               (0 = Sunday; default [0, 6])
//                             recipientZone({ personZone, hqZone }) -> { zone; source: "person" | "hq" } | { zone: null; ask: true }
//   @/lib/schedule/scheduler  MIN_GAP_MS
//                             planSchedule({ items: Array<{ id; zone; weekend?; earliestMs }>, nowMs, cap, minGapMs, seed }) -> Array<{ id; atMs }>
//                             scheduleApproved(db, { ws, nowMs, seed? }) -> { scheduled: string[]; waiting: Array<{ stepId; reason }> }
//                             reopenCatchUp(db, { ws, nowMs }) -> { rescheduled: string[] }
import { describe, it, expect, afterEach } from "vitest";
import fc from "fast-check";
import { local, inDefaultWindow, at, ZONES20, zoneWorld, DAY, type GateWorld } from "../support/sched";
import { createSuppressor } from "@/lib/suppression/suppress";
import { WORK_HOURS, validZone, inWindow, nextWindowStart, weekendFor, recipientZone } from "@/lib/schedule/window";
import { MIN_GAP_MS, planSchedule, scheduleApproved, reopenCatchUp } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function scheduledFor(x: GateWorld, stepId: string): Promise<{ status: string; ms: number | null }> {
  const r = await x.rig.db.query<{ status: string; s: string | Date | null }>("select status, scheduled_for as s from sequence_steps where id = $1", [stepId]);
  const s = r.rows[0].s;
  return { status: r.rows[0].status, ms: s === null ? null : typeof s === "string" ? Date.parse(s) : s.getTime() };
}

describe("BP-12b the working-hours window (GC-B5)", () => {
  it("the scheduler writes scheduled_for inside the London recipient's hours, never in the founder's", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "recipient work hours Mon–Fri 08:00–18:00 local (our estimate)"
    w = await zoneWorld("Europe/London");
    const now = at("Europe/London", 2026, 12, 8, 3);
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: now, seed: 1 });
    expect(r.scheduled).toContain(w.o.steps[0].id);
    const s = await scheduledFor(w, w.o.steps[0].id);
    expect(s.status).toBe("scheduled");
    expect(s.ms).not.toBeNull();
    expect(s.ms!).toBeGreaterThanOrEqual(now);
    expect(inDefaultWindow(s.ms!, "Europe/London")).toBe(true);
  });

});

describe("BP-12b recipient zone: the person's, else HQ, else wait and ask", () => {
  it("with no zone at all the step is not scheduled; it waits with a question", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "otherwise wait and ask"
    w = await zoneWorld(null, null);
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    expect(r.scheduled).not.toContain(w.o.steps[0].id);
    const wait = r.waiting.find((x) => x.stepId === w!.o.steps[0].id);
    expect(wait?.reason).toMatch(/time zone/i);
    expect((await scheduledFor(w, w.o.steps[0].id)).ms).toBeNull();
  });

  it("the HQ zone is used when the person's is unknown", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "HQ zone if the person's is unknown"
    w = await zoneWorld(null, "Asia/Tokyo");
    const now = w.rig.clock.now; // 02:00 Tuesday in Tokyo
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: now, seed: 1 });
    const s = await scheduledFor(w, w.o.steps[0].id);
    expect(inDefaultWindow(s.ms!, "Asia/Tokyo")).toBe(true);
  });
});

describe("BP-12b the laptop asleep through a window (JOB-44)", () => {
  it("on reopen an overdue step is re-checked and moved into the next window, never sent late at night", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given the laptop asleep through a step's send window When the app reopens Then the step is re-checked (replies, suppression, region, staleness) and rescheduled into the recipient's next working window, never sent late at night (JOB-44, GC-B5)"
    w = await zoneWorld("America/Los_Angeles", null, {
      people: [
        { email: "dana@example.com", timeZone: "America/Los_Angeles" },
        { email: "lee@example.com", timeZone: "America/Los_Angeles" },
      ],
      steps: [
        { channel: "email", dayOffset: 0, person: 0 },
        { channel: "email", dayOffset: 0, person: 1 },
      ],
    });
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    // Lee opts out while the laptop sleeps.
    await createSuppressor(w.rig.db).suppress(w.rig.ws, { email: "lee@example.com" }, "reply_opt_out");
    const reopen = at("America/Los_Angeles", 2026, 12, 7, 23, 30); // 23:30 the same day
    const r = await reopenCatchUp(w.rig.db, { ws: w.rig.ws, nowMs: reopen });
    expect(r.rescheduled).toContain(w.o.steps[0].id);
    const s = await scheduledFor(w, w.o.steps[0].id);
    expect(s.ms!).toBeGreaterThan(reopen);
    expect(inDefaultWindow(s.ms!, "America/Los_Angeles")).toBe(true);
    expect(local(s.ms!, "America/Los_Angeles")).toMatchObject({ d: 8 });
    expect((await scheduledFor(w, w.o.steps[1].id)).status).toBe("cancelled");
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
