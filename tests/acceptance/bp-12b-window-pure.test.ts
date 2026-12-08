// BP-12b tests-first (tests-ahead draft, D461), the pure half of bp-12b-window.test.ts: moved
// here unchanged (D462) so they run on pull requests before BP-07/09/11/12a merge; the database
// half stays in bp-12b-window.test.ts (needsProvider until those prompts are on main).
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { local, inDefaultWindow, at, ZONES20, DAY } from "../support/tz";
import { WORK_HOURS, validZone, inWindow, nextWindowStart, weekendFor, recipientZone } from "@/lib/schedule/window";
import { MIN_GAP_MS, planSchedule } from "@/lib/schedule/scheduler";

describe("BP-12b the working-hours window (GC-B5)", () => {
  it("a London recipient due at 03:00 London time is sent at or after 08:00 London time on a weekday", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "A London recipient due at 03:00 London time is sent at or after 08:00 London time on a weekday (GC-B5)."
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

  it("a half-hour-offset zone and a DST weekend still land inside local 08:00–18:00", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Property test: 50 random approvals across time zones, 10,000 schedules across DST changes never break a window rule (JOB-33)."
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
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "holiday calendars beyond Mon–Fri (weekends are Sat/Sun)"
    expect(weekendFor("SA")).toEqual([5, 6]);
    expect(weekendFor(null)).toEqual([0, 6]);
    const thu = at("Asia/Riyadh", 2026, 12, 10, 19); // Thursday evening
    const t = nextWindowStart(thu, "Asia/Riyadh", weekendFor("SA"));
    expect(local(t, "Asia/Riyadh")).toMatchObject({ weekday: 0, h: 8 });
  });

  it("only IANA zones are accepted", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "The time zone comes from a sourced fact or HQ, never guessed by the AI (AI-45);"
    for (const z of ["Europe/London", "America/St_Johns", "Australia/Lord_Howe"]) expect({ z, ok: validZone(z) }).toEqual({ z, ok: true });
    for (const z of ["PST", "Mars/Base", "", "+05:30", "GMT+1 "]) expect({ z, ok: validZone(z) }).toEqual({ z, ok: false });
  });
});

describe("BP-12b recipient zone: the person's, else HQ, else wait and ask", () => {
  it("person zone first, then HQ, then ask (never the founder's zone)", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "if that is unknown too, wait and ask."
    expect(recipientZone({ personZone: "Europe/London", hqZone: "America/New_York" })).toEqual({ zone: "Europe/London", source: "person" });
    expect(recipientZone({ personZone: null, hqZone: "America/New_York" })).toEqual({ zone: "America/New_York", source: "hq" });
    expect(recipientZone({ personZone: null, hqZone: null })).toEqual({ zone: null, ask: true });
  });

});

describe("BP-12b spacing property across DST (JOB-33)", () => {
  it(
    "10,000 schedules of 50 random approvals across time zones and 2026–2027 DST changes: every send is in its window, spaced, and under the cap",
    { timeout: 180_000 },
    () => {
      // @spec: prompts/BP-12b-scheduler-sequences-pause.md "50 random approvals across time zones, 10,000 schedules across DST changes never break a window rule (JOB-33)."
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

