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
  it("a London recipient due at 03:00 London time is sent at or after 08:00 London time on a weekday", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a London recipient due at 03:00 London time Then it is sent at or after 08:00 London time on a weekday (GC-B5)"
    expect(WORK_HOURS).toEqual({ start: 8, end: 18 });
    const due = at("Europe/London", 2026, 12, 8, 3); // Tuesday 03:00
    const t = nextWindowStart(due, "Europe/London");
    expect(t).toBeGreaterThanOrEqual(due);
    expect(local(t, "Europe/London")).toMatchObject({ d: 8, h: 8 });
    expect(inWindow(t, "Europe/London")).toBe(true);
    // Friday 19:00 rolls to Monday 08:00.
    const fri = at("Europe/London", 2026, 12, 11, 19);
    expect(local(nextWindowStart(fri, "Europe/London"), "Europe/London")).toMatchObject({ d: 14, h: 8, weekday: 1 });
  });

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

  it("a half-hour-offset zone and a DST weekend still land inside local 08:00–18:00", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "DST weekends, a recipient in a half-hour-offset zone"
    const kolkata = nextWindowStart(at("Asia/Kolkata", 2026, 12, 8, 7, 45), "Asia/Kolkata");
    expect(local(kolkata, "Asia/Kolkata")).toMatchObject({ h: 8, mi: 0 });
    // US spring-forward Sunday 2026-03-08: Monday's 08:00 is still 08:00 local.
    const ny = nextWindowStart(at("America/New_York", 2026, 3, 8, 1, 30), "America/New_York");
    expect(local(ny, "America/New_York")).toMatchObject({ mo: 3, d: 9, h: 8, mi: 0 });
    // EU fall-back Sunday 2026-10-25.
    const be = nextWindowStart(at("Europe/Berlin", 2026, 10, 25, 2, 30), "Europe/Berlin");
    expect(local(be, "Europe/Berlin")).toMatchObject({ mo: 10, d: 26, h: 8, mi: 0 });
  });

  it("a Fri–Sat weekend country never gets a Friday send (JOB-32)", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "weekends and holidays defined"
    expect(weekendFor("SA")).toEqual([5, 6]);
    expect(weekendFor(null)).toEqual([0, 6]);
    const thu = at("Asia/Riyadh", 2026, 12, 10, 19); // Thursday evening
    const t = nextWindowStart(thu, "Asia/Riyadh", weekendFor("SA"));
    expect(local(t, "Asia/Riyadh")).toMatchObject({ weekday: 0, h: 8 });
  });

  it("only IANA zones are accepted", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "recipient zone from a sourced fact or HQ, never guessed"
    for (const z of ["Europe/London", "America/St_Johns", "Australia/Lord_Howe"]) expect({ z, ok: validZone(z) }).toEqual({ z, ok: true });
    for (const z of ["PST", "Mars/Base", "", "+05:30", "GMT+1 "]) expect({ z, ok: validZone(z) }).toEqual({ z, ok: false });
  });
});

describe("BP-12b recipient zone: the person's, else HQ, else wait and ask", () => {
  it("person zone first, then HQ, then ask (never the founder's zone)", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "HQ zone if the person's is unknown, otherwise wait and ask"
    expect(recipientZone({ personZone: "Europe/London", hqZone: "America/New_York" })).toEqual({ zone: "Europe/London", source: "person" });
    expect(recipientZone({ personZone: null, hqZone: "America/New_York" })).toEqual({ zone: "America/New_York", source: "hq" });
    expect(recipientZone({ personZone: null, hqZone: null })).toEqual({ zone: null, ask: true });
  });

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

describe("BP-12b spacing property across DST (JOB-33)", () => {
  it(
    "10,000 schedules of 50 random approvals across time zones and 2026–2027 DST changes: every send is in its window, spaced, and under the cap",
    { timeout: 180_000 },
    () => {
      // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given 50 random approvals across time zones When the property test runs 10,000 schedules across DST changes Then no window rule is ever broken (JOB-33)"
      const start = Date.UTC(2026, 0, 1);
      const span = Date.UTC(2027, 11, 31) - start;
      fc.assert(
        fc.property(
          fc.array(fc.record({ zone: fc.constantFrom(...ZONES20), offset: fc.integer({ min: 0, max: 6 * DAY }) }), { minLength: 1, maxLength: 50 }),
          fc.integer({ min: 0, max: span }),
          fc.integer({ min: 1, max: 30 }),
          fc.integer(),
          (items, from, cap, seed) => {
            const nowMs = start + from;
            const plan = planSchedule({
              items: items.map((x, i) => ({ id: `s${i}`, zone: x.zone, earliestMs: nowMs + x.offset })),
              nowMs,
              cap,
              minGapMs: MIN_GAP_MS,
              seed,
            });
            const byId = new Map(items.map((x, i) => [`s${i}`, x]));
            const times = plan.map((p) => p.atMs).sort((a, b) => a - b);
            for (let k = 1; k < times.length; k++) if (times[k] - times[k - 1] < MIN_GAP_MS) return false;
            for (const p of plan) {
              const x = byId.get(p.id)!;
              if (p.atMs < nowMs + x.offset) return false;
              if (!inDefaultWindow(p.atMs, x.zone)) return false;
            }
            // Never more than `cap` in any 24 h window of the one mailbox.
            for (let k = 0; k < times.length; k++) if (times.filter((t) => t >= times[k] && t < times[k] + DAY).length > cap) return false;
            return new Set(plan.map((p) => p.id)).size === plan.length;
          },
        ),
        { numRuns: 10_000 },
      );
    },
  );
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
