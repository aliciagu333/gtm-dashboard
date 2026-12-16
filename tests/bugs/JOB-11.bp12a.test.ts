// JOB-11 (home BP-12a, also BP-00a): only the production site sends real prospect email. On a
// staging build a prospect outside the test list gets nothing, Gmail sees 0 calls, and the slot
// is given back.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, ALLOWLIST, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-11 staging never emails a real prospect", () => {
  it("staging, a non-allowlisted prospect: refused, 0 Gmail send calls, no slot used", async () => {
    w = await gateWorld({ people: [{ email: "real.prospect@acme.example" }] });
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, { ...w.deps(), appEnv: "staging" as const, allowlist: ALLOWLIST });
    expect(r.result).not.toBe("sent");
    expect(w.rig.fake.callCount("messages.send")).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
  });
});
