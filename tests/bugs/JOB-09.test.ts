// JOB-09 (home BP-12a): cancel means stop. With the kill switch on, a run that was already past
// scheduling is blocked at the gate, including a kill that lands while the run is in flight.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { FakeHttpRequest } from "@/fakes/gmail";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-09 the kill switch stops runs already under way", () => {
  it("kill switch on before the run: held at kill_switch", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled' where id = $1", [w.o.steps[0].id]);
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "kill_switch" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });

  it("kill switch on while the run is in flight: no Gmail send", async () => {
    w = await gateWorld();
    const rig = w.rig;
    const t = rig.fake.transport();
    let hit = false;
    const gmail = new GmailAdapter({
      transport: async (req: FakeHttpRequest) => {
        if (!hit && req.method === "GET") {
          hit = true;
          await rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
        }
        return t(req);
      },
      getToken: () => rig.token,
      nowMs: () => rig.clock.now,
    });
    const r = await sendStep(rig.db, { stepId: w.o.steps[0].id }, w.deps({ gmail }));
    expect(r.result).not.toBe("sent");
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});
