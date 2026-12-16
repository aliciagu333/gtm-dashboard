// EM-19 (home BP-12b): the approval is bound to the recipient. If the person's address changes
// after approval, canSend blocks until the sequence is approved again.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { canSend } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-19 wrong recipient after approval", () => {
  it("approved for dana@, person changed to dana.reyes@: held at approval", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await w.rig.db.raw.query("update people set email = 'dana.reyes@example.com' where id = $1", [w.o.people[0].id]);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "approval" });
  });
});
