// DB-61 (home BP-12b): the cap's day is the mailbox's local day in its IANA zone, including on
// the 2026 DST dates (Mar 8, Nov 1).
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, local, MIN, TODAY, getCount, type GateWorld } from "../support/sched";
import { capDay, reserveSlot } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

const LA = "America/Los_Angeles";

describe("DB-61 the counter day is local", () => {
  it("23:59 and 00:01 local fall on different days, on ordinary and DST dates", () => {
    for (const [y, mo, d] of [[2026, 12, 7], [2026, 3, 7], [2026, 3, 8], [2026, 10, 31], [2026, 11, 1]] as const) {
      const a = at(LA, y, mo, d, 23, 59);
      const b = a + 2 * MIN;
      expect(capDay(a, LA)).toBe(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
      expect(capDay(b, LA)).not.toBe(capDay(a, LA));
    }
  });

  it("two reservations at 23:59 and 00:01 land in two counter rows", async () => {
    w = await zoneWorld(LA);
    const a = at(LA, 2026, 12, 7, 23, 59);
    expect((await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: a })).ok).toBe(true);
    expect((await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: a + 2 * MIN })).ok).toBe(true);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, "2026-12-08")).toBe(1);
  });
});
