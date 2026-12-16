// JOB-06 re-test for BP-12b (home BP-03a): a delayed send job with an old or broken payload
// fails safe: no email; a current payload is handled.
//   @/lib/schedule/scheduler  runSendJob(db, payload: unknown, deps) -> { result: "skipped"; reason } | outcome of sendStep
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { runSendJob } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-06 old payloads fail safe", () => {
  it("payload v1 shapes and garbage: skipped, 0 sends; the current shape works", async () => {
    w = await zoneWorld("America/Los_Angeles");
    for (const p of [{ step: w.o.steps[0].id }, { stepId: 42 }, null, "x", { stepId: w.o.steps[0].id, to: "someone.else@example.com" }]) {
      const r = await runSendJob(w.rig.db, p, w.deps());
      expect(r.result === "sent").toBe(false);
    }
    expect(w.rig.fake.sendCount()).toBe(0);
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now]);
    expect(await runSendJob(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    expect(w.rig.fake.messages.find((m) => m.labelIds.includes("SENT"))?.headers.to).toBe("dana@example.com");
  });
});
