// JOB-30 (home BP-12b): DST gaps and overlaps. Around every 2026–2027 transition of 20 zones
// (both hemispheres, Lord Howe's 30-minute DST, 30/45-minute offsets) the next window start is
// inside local 08:00–18:00 and never before the due time.
import { describe, it, expect, afterEach } from "vitest";
import { local, inDefaultWindow, ZONES20, DAY, HOUR, MIN } from "../support/sched";
import fc from "fast-check";
import { nextWindowStart } from "@/lib/schedule/window";

function offsetMin(ms: number, zone: string): number {
  const l = local(ms, zone);
  return Math.round((Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi) - Math.floor(ms / MIN) * MIN) / MIN);
}

function transitions(zone: string): number[] {
  const out: number[] = [];
  const from = Date.UTC(2026, 0, 1);
  const to = Date.UTC(2028, 0, 1);
  let prev = offsetMin(from, zone);
  for (let t = from + 6 * HOUR; t < to; t += 6 * HOUR) {
    const o = offsetMin(t, zone);
    if (o !== prev) out.push(t);
    prev = o;
  }
  return out;
}

describe("JOB-30 DST property", () => {
  it(
    "every transition of 20 zones, due times from 2 days before to 2 days after",
    { timeout: 120_000 },
    () => {
      const cases = ZONES20.flatMap((z) => transitions(z).map((t) => ({ z, t })));
      expect(cases.length).toBeGreaterThan(40);
      fc.assert(
        fc.property(fc.constantFrom(...cases), fc.integer({ min: -2 * DAY, max: 2 * DAY }), ({ z, t }, d) => {
          const due = t + d;
          const s = nextWindowStart(due, z);
          return s >= due && inDefaultWindow(s, z) && s - due < 4 * DAY;
        }),
        { numRuns: 5_000 },
      );
    },
  );
});
