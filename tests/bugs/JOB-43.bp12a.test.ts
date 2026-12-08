// JOB-43 re-test for BP-12a (home BP-03d): the reservation sweeper is a scheduled job with a
// heartbeat; when it stops, the watchdog raises an alert.
//   @/lib/send/caps  RESERVATION_SWEEP_PERIOD_MS; runReservationSweepJob(db, { ws, nowMs }) (heartbeat kind "send_reservations")
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { runReservationSweepJob, RESERVATION_SWEEP_PERIOD_MS } from "@/lib/send/caps";
import { healthLine, runWatchdog } from "@/lib/jobs/health";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-43 the BP-12a sweeper cannot die silently", () => {
  it("a run beats; a heartbeat older than 2x its period raises an alert", async () => {
    w = await gateWorld();
    const at = w.rig.clock.now;
    await runReservationSweepJob(w.rig.db, { ws: w.rig.ws, nowMs: at });
    const line = await healthLine(w.rig.db, w.rig.ws, at);
    expect(line.find((h) => h.kind === "send_reservations")).toMatchObject({ state: "ok", periodMs: RESERVATION_SWEEP_PERIOD_MS });
    expect((await runWatchdog(w.rig.db, w.rig.ws, { nowMs: at + RESERVATION_SWEEP_PERIOD_MS })).alerts).toBe(0);
    expect((await runWatchdog(w.rig.db, w.rig.ws, { nowMs: at + 3 * RESERVATION_SWEEP_PERIOD_MS })).alerts).toBeGreaterThanOrEqual(1);
  });
});
