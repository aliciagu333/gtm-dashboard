import { describe, it, expect } from "vitest";
import { isLeaderChangedError } from "@/lib/db/client";
import { writeOnce, writeInfra } from "@/lib/db/write";
import type { PgClient } from "@/lib/db/client";

// Issue 128 (DB-108): when the tab holding the database closes mid-write, the write waits for the
// new leader and runs once more with the same idempotency id, so it lands exactly once.
const leaderChanged = () => Object.assign(new Error("Leader changed, pending operation in indeterminate state"), { name: "LeaderChangedError" });

function fakeClient(failures: number) {
  let calls = 0;
  let readyCalls = 0;
  const client = {
    ready: async () => void readyCalls++,
    transaction: async <T>(fn: (tx: PgClient) => Promise<T>) => {
      calls++;
      if (calls <= failures) throw leaderChanged();
      const tx = { query: async () => ({ rows: [{ id: "k" }] }) } as unknown as PgClient;
      return fn(tx);
    },
  } as unknown as PgClient;
  return { client, calls: () => calls, readyCalls: () => readyCalls };
}

describe("leader handover (DB-108)", () => {
  it("recognises the PGlite leader-changed error by name or message", () => {
    expect(isLeaderChangedError(leaderChanged())).toBe(true);
    expect(isLeaderChangedError(new Error("Leader changed, pending operation in indeterminate state"))).toBe(true);
    expect(isLeaderChangedError(new Error("disk full"))).toBe(false);
    expect(isLeaderChangedError("Leader changed")).toBe(false);
  });

  it("writeOnce waits for the new leader and retries once", async () => {
    const f = fakeClient(1);
    const r = await writeOnce(f.client, "id-1", async () => "done");
    expect(r).toEqual({ applied: true, result: "done" });
    expect(f.calls()).toBe(2);
    expect(f.readyCalls()).toBe(1);
  });

  it("writeInfra retries too, also when one closing tab is announced twice (D276); a tab that never settles is reported, not hidden", async () => {
    const ok = fakeClient(1);
    expect((await writeInfra(ok.client, "id-2", async () => 1)).applied).toBe(true);
    expect((await writeInfra(fakeClient(2).client, "id-5", async () => 1)).applied).toBe(true);
    const never = fakeClient(9);
    await expect(writeInfra(never.client, "id-3", async () => 1)).rejects.toThrow(/Leader changed/);
    expect(never.calls()).toBe(3);
  });

  it("another error is never retried", async () => {
    const client = { transaction: async () => { throw new Error("boom"); } } as unknown as PgClient;
    await expect(writeOnce(client, "id-4", async () => 1)).rejects.toThrow("boom");
  });
});
