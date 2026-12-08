import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, seedBulkAccounts, seedWorkspace } from "../support/accounts";
import { listAccounts, rankAccounts } from "@/lib/accounts/list";
import { segmentBoard } from "@/lib/accounts/segments";

// UI-92 (re-tested at BP-05b): a seeded 2,000-account workspace keeps Accounts fast. The
// locked tests/bugs/UI-92.test.ts is unchanged (D171); this file adds the Accounts data-layer
// budget, and tests/e2e/bp-05b-accounts.spec.ts checks LCP and INP on the production build.
// The data layer gets a share of the 2.5 s LCP budget (BUDGETS.lcpMs): one list read of 2,000
// accounts with ranking must finish within 1.5 s in the test database.
const LIST_READ_MS = 1500;

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-92 Accounts at 2,000 accounts", () => {
  it("the ranked list and the segment board read within the budget", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT8 "Given 2,000 seeded accounts When the list loads on the production build Then the performance budget holds"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await seedBulkAccounts(db, ctx, 2000);
    expect(await count(db, "select 1 from accounts")).toBe(2000);
    await listAccounts(db, ctx.ws); // warm the query plan once
    const t0 = performance.now();
    const { rows, total } = await listAccounts(db, ctx.ws);
    const listMs = performance.now() - t0;
    expect(total).toBe(2000);
    expect(rows.length).toBeGreaterThan(0);
    expect(listMs, `listAccounts took ${listMs.toFixed(0)} ms`).toBeLessThanOrEqual(LIST_READ_MS);
    // fit first: the first row meets 10 of 10, the last 0
    expect(rows[0].fitLabel).toMatch(/^Meets 10 of 10/);
    const t1 = performance.now();
    await listAccounts(db, ctx.ws, { sort: { key: "company", dir: "desc" }, filter: { strength: "Some" } });
    expect(performance.now() - t1).toBeLessThanOrEqual(LIST_READ_MS);
    const t2 = performance.now();
    await rankAccounts(db, ctx.ws);
    await segmentBoard(db, ctx.ws);
    expect(performance.now() - t2).toBeLessThanOrEqual(LIST_READ_MS);
  });
});
