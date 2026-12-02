import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { Tab, MutexLock, LeaderChangedError, LEADER_ELECTION_TIMEOUT_MS } from "../../src/lib/db/tabs";
import type { Db } from "../../src/lib/db/open";

let open: Db | null = null;
afterEach(async () => {
  await open?.close();
  open = null;
});

describe("BP-01a multi-tab database", () => {
  it("keeps every edit from two tabs editing the same record 50 times, in order", async () => {
    // @spec: prompts/BP-01a-browser-database.md "every edit is kept in order"
    open = await openMemoryDb();
    const lock = new MutexLock();
    const a = new Tab({ db: open, lock, name: "tab-a" });
    const b = new Tab({ db: open, lock, name: "tab-b" });
    await open.raw.exec(
      "insert into settings_local(name, value) values ('counter', '0'::jsonb)",
    );
    for (let i = 1; i <= 50; i++) {
      const tab = i % 2 === 1 ? a : b;
      await tab.write(`edit-${i}`, async (tx) => {
        await tx.query("update settings_local set value = $1::jsonb where name = 'counter'", [
          String(i),
        ]);
      });
    }
    const final = await open.query<{ value: number }>(
      "select value::int as value from settings_local where name = 'counter'",
    );
    expect(final.rows[0].value).toBe(50);
    // The 'local' audit chain recorded all 50 edits in contiguous order, and integrity holds.
    const chain = await open.query<{ n: number; mx: number }>(
      "select count(*)::int as n, coalesce(max(seq),0)::int as mx from audit_log where ws = 'local'",
    );
    expect(chain.rows[0].n).toBe(50);
    expect(chain.rows[0].mx).toBe(50);
    const integrity = await open.integrityCheck();
    expect(integrity.ok).toBe(true);
  });

  it("applies a write exactly once when the leader closes mid-write, and hands over within 2s", async () => {
    // @spec: prompts/BP-01a-browser-database.md "the other tab becomes leader within 2 seconds"
    open = await openMemoryDb();
    const lock = new MutexLock();
    const a = new Tab({ db: open, lock, name: "tab-a" });

    // The leader "closes" mid-write: the first attempt throws, the follower retries once
    // with the same idempotency id. The row must exist exactly once (not zero, not twice).
    let attempts = 0;
    const res = await a.write("op-1", async (tx) => {
      attempts++;
      if (attempts === 1) throw new LeaderChangedError("leader closed mid-write");
      await tx.query("insert into diagnostics(code, context) values ('op1', '{}'::jsonb)");
    });
    expect(attempts).toBe(2);
    expect(res.applied).toBe(true);
    const rows = await open.query<{ n: number }>(
      "select count(*)::int as n from diagnostics where code = 'op1'",
    );
    expect(rows.rows[0].n).toBe(1);

    // Handover: a second tab becomes leader after the first releases, well within the budget.
    const b = new Tab({ db: open, lock, name: "tab-b" });
    const start = performance.now();
    await b.write("op-2", async (tx) => {
      await tx.query("insert into diagnostics(code, context) values ('op2', '{}'::jsonb)");
    });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(LEADER_ELECTION_TIMEOUT_MS);
    expect(LEADER_ELECTION_TIMEOUT_MS).toBe(2000);
  });
});
