// EM-57 (home BP-12a, also BP-33): extra mailboxes never lift a domain over its cap: 3
// mailboxes on one domain, each with room, still sum to at most the domain's 30.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, addMailbox, setRamp, TODAY, FOUNDER_DOMAIN, type GateWorld } from "../support/gate";
import { reserveSlot } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-57 the domain never becomes a bulk sender", () => {
  it("3 mailboxes on one domain, 40 attempts each: the domain total is 30", async () => {
    w = await gateWorld();
    await setRamp(w.rig, 12);
    const boxes = [w.rig.mailboxId, await addMailbox(w.rig, "sam@example.com", { cleanDays: 12 }), await addMailbox(w.rig, "kim@example.com", { cleanDays: 12 })];
    const attempts = boxes.flatMap((b) => Array.from({ length: 40 }, () => b));
    const rs = await Promise.all(attempts.map((b) => reserveSlot(w!.rig.db, { mailboxId: b, nowMs: w!.rig.clock.now })));
    expect(rs.filter((r) => r.ok).length).toBe(30);
    expect(await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(30);
    let sum = 0;
    for (const b of boxes) sum += await getCount(w.rig, "mailbox", b, TODAY);
    expect(sum).toBe(30);
  });
});
