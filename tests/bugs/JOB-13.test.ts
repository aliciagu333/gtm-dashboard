// JOB-13 (home BP-12b): a tick never sleeps to wait for the next spaced send: with 20 sends
// spaced minutes apart it sends what is due and returns at once.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, MIN, type GateWorld } from "../support/sched";
import { runSchedulerTick } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-13 no run holds the slot while waiting", () => {
  it("20 sends 3 minutes apart: one tick sends only the due one and returns fast", async () => {
    const emails = Array.from({ length: 20 }, (_, i) => (i === 0 ? "dana@example.com" : `p${i}@example.com`));
    w = await zoneWorld("America/Los_Angeles", null, {
      people: emails.map((email) => ({ email, timeZone: "America/Los_Angeles" })),
      steps: emails.map((_, i) => ({ channel: "email" as const, dayOffset: 0, person: i })),
    });
    for (const [i, s] of w.o.steps.entries()) {
      await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [s.id, w.rig.clock.now + i * 3 * MIN]);
    }
    const t0 = performance.now();
    const r = await runSchedulerTick(w.rig.db, { ...w.deps(), allowlist: emails });
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(r.sent).toBe(1);
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});
