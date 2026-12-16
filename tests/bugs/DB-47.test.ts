// DB-47 (home BP-12b): pause and kill flags are read from the primary database every time, never
// a cache: a kill set at T blocks a send reserved at T+1 s, even right after a read that saw it off.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { sendStep } from "@/lib/send/dispatch";
import { statusStrip } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-47 no stale pause cache", () => {
  it("kill on at T, a send at T+1 s is held, though a read at T-1 s saw sending on", async () => {
    w = await zoneWorld("America/Los_Angeles");
    const before = await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: w.deps().operator });
    expect(before.state).not.toBe("stopped");
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
    w.rig.clock.now += 1000;
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "kill_switch" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
