// EM-59 (home BP-12b, also BP-13): a final message whose text part has no footer never leaves:
// the builder says FOOTER_MISSING and the gate's legal and footer check fails.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { buildStepMessage } from "@/lib/send/message";
import { canSend } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-59 footer missing", () => {
  it("no postal address means no footer: FOOTER_MISSING and the gate holds at legal_footer", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await w.rig.db.raw.query("update legal_identity set postal_address = ''");
    expect(await buildStepMessage(w.rig.db, { stepId: w.o.steps[0].id, nowMs: w.rig.clock.now })).toMatchObject({ ok: false, code: "FOOTER_MISSING" });
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "legal_footer" });
  });
});
