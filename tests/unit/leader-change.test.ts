// D276: a query that PGlite would leave waiting for good ends when the database's tab changes.
import { describe, expect, it, vi } from "vitest";
import { endOnLeaderChange } from "@/lib/app/leader-change";

function shared() {
  const listeners = new Set<() => void>();
  return {
    waitReady: Promise.resolve(),
    onLeaderChange(cb: () => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    change: () => [...listeners].forEach((l) => l()),
    listeners,
    // PGlite's shape: the clean-up after `fn` is what gets lost.
    async _runExclusiveQuery<T>(fn: () => Promise<T>): Promise<T> {
      return fn();
    },
    async _runExclusiveTransaction<T>(fn: () => Promise<T>): Promise<T> {
      return fn();
    },
    syncToFs: vi.fn(async () => undefined),
    dumpDataDir: vi.fn(async () => new Blob(["x"])),
  };
}
const changed = () => new Error("leader changed");

describe("endOnLeaderChange (D276)", () => {
  it("a step whose clean-up never answers ends with the retryable error", async () => {
    const db = endOnLeaderChange(shared(), changed);
    const never = () => new Promise<never>(() => undefined);
    for (const step of [db._runExclusiveQuery(never), db._runExclusiveTransaction(never)]) {
      const out = expect(step).rejects.toThrow("leader changed");
      db.change();
      await out;
    }
  });
  it("otherwise results and errors pass through, and nothing is left listening", async () => {
    const db = endOnLeaderChange(shared(), changed);
    expect(await db._runExclusiveQuery(async () => 7)).toBe(7);
    await expect(db._runExclusiveTransaction(async () => Promise.reject(new Error("sql")))).rejects.toThrow("sql");
    await db.syncToFs();
    expect(await (await db.dumpDataDir()).text()).toBe("x");
    db.change();
    expect(db.listeners.size).toBe(0);
  });
});
