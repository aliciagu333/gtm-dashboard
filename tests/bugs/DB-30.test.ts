// DB-30 (home BP-12a): the cap is reserved in one atomic statement. With 29 of 30 used, 50
// concurrent reservations give exactly one slot, repeated 100 times.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, getCount, setRamp, TODAY, FOUNDER_DOMAIN, type GateWorld } from "../support/gate";
import { reserveSlot } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-30 no read-modify-write race on the cap", () => {
  it(
    "cap 30 with 29 used: 50 concurrent reservations, exactly 1 succeeds, 100 times",
    { timeout: 180_000 },
    async () => {
      w = await gateWorld();
      await setRamp(w.rig, 12);
      for (let round = 0; round < 100; round++) {
        await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 29);
        await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 0);
        const rs = await Promise.all(Array.from({ length: 50 }, () => reserveSlot(w!.rig.db, { mailboxId: w!.rig.mailboxId, nowMs: w!.rig.clock.now })));
        expect({ round, ok: rs.filter((r) => r.ok).length }).toEqual({ round, ok: 1 });
        expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(30);
      }
    },
  );
});
