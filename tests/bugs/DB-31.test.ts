// DB-31 (home BP-12a): one lock order (mailbox, then domain) on every path, so concurrent
// reservations on two mailboxes of one domain never deadlock and respect both caps.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, addMailbox, setRamp, TODAY, FOUNDER_DOMAIN, type GateWorld } from "../support/gate";
import { reserveSlot, releaseSlot } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-31 fixed lock order, no deadlock", () => {
  it(
    "2 mailboxes on 1 domain, 100 concurrent reservations and releases in random order: no error, both caps hold",
    { timeout: 60_000 },
    async () => {
      w = await gateWorld();
      await setRamp(w.rig, 12);
      const b = await addMailbox(w.rig, "sam@example.com", { cleanDays: 12 });
      const boxes = [w.rig.mailboxId, b];
      let seed = 7;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const ops = Array.from({ length: 100 }, () => ({ box: boxes[rnd() < 0.5 ? 0 : 1], release: rnd() < 0.2 }));
      const results = await Promise.allSettled(
        ops.map((o) => (o.release ? releaseSlot(w!.rig.db, { mailboxId: o.box, day: TODAY }) : reserveSlot(w!.rig.db, { mailboxId: o.box, nowMs: w!.rig.clock.now }))),
      );
      expect(results.filter((r) => r.status === "rejected")).toEqual([]);
      const a = await getCount(w.rig, "mailbox", boxes[0], TODAY);
      const bb = await getCount(w.rig, "mailbox", boxes[1], TODAY);
      const d = await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY);
      expect(a).toBeLessThanOrEqual(30);
      expect(bb).toBeLessThanOrEqual(30);
      expect(d).toBeLessThanOrEqual(30);
      expect(a + bb).toBe(d);
    },
  );
});
