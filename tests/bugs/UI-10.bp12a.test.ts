// UI-10 re-test for BP-12a (home BP-09): what was approved is the version that sends. A newer
// sequence version saved after approval fails the gate's approval check.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { canSend } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-10 the gate sends only the approved version", () => {
  it("version 2 saved after version 1 was approved: held at approval", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("update sequences set version = 2 where id = $1", [w.o.sequenceId]);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "approval" });
  });
});
