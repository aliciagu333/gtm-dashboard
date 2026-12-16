// Contract restore-hold (BP-13b, D483): an in-memory fake and the conformance suite that the fake
// now, and BP-13's real module later (tests/unit/contracts/restore-hold.real.test.ts), must pass.
import { describe, it, expect } from "vitest";
import type { RestoreHold, FoundReply } from "../../../src/lib/contracts/restore-hold";
import type { Db } from "../../../src/lib/db/open";

export function createFakeRestoreHold(): RestoreHold {
  const held = new WeakMap<object, number>();
  return {
    async onRestored(db, o) {
      held.set(db, o.backupAtMs);
    },
    async active(db) {
      return held.has(db);
    },
    async catchUp(db, _ws, o) {
      const since = held.get(db);
      if (since === undefined) return { cleared: true };
      try {
        await o.searchReplies({ afterMs: since });
      } catch {
        return { cleared: false };
      }
      held.delete(db);
      return { cleared: true };
    },
  };
}

export function restoreHoldConformance(label: string, make: () => Promise<{ hold: RestoreHold; db: Db; ws: string; done?: () => Promise<void> }>): void {
  describe(`restore-hold contract: ${label}`, () => {
    it("a restore sets the hold; a failed search keeps it; a finished search since the backup's time clears it", async () => {
      const { hold, db, ws, done } = await make();
      try {
        await hold.onRestored(db, { backupAtMs: 1_000_000 });
        expect(await hold.active(db)).toBe(true);
        const failing = await hold.catchUp(db, ws, { searchReplies: async () => Promise.reject(new Error("offline")), nowMs: 2_000_000 });
        expect(failing.cleared).toBe(false);
        expect(await hold.active(db)).toBe(true);
        const asked: number[] = [];
        const ok = await hold.catchUp(db, ws, {
          searchReplies: async (q): Promise<FoundReply[]> => {
            asked.push(q.afterMs);
            return [];
          },
          nowMs: 2_000_000,
        });
        expect(asked).toEqual([1_000_000]);
        expect(ok.cleared).toBe(true);
        expect(await hold.active(db)).toBe(false);
      } finally {
        await done?.();
      }
    });
  });
}
