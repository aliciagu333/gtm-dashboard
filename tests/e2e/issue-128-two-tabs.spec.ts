import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// Issue #128 tests-first (Tier 1: DB-107, DB-108, UI-52). Two tabs of the same browser profile
// share ONE database: a write in either tab is visible in the other at once, and the last tab
// to save can never overwrite what the other saved. Closing the tab that holds the database
// (the leader) hands it to the other tab with no data lost.
//   Tab A = Today (the first-visit agent card: "Got it" writes memberships.agent_card_seen_at)
//   Tab B = Settings (a stage switch writes workspaces.current_stage)
// @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md §2 one leader tab owns the database
// @spec: docs/spec/BUG_PREVENTION.md DB-107 DB-108 UI-52

const cfg = { autoSignedIn: true, setup: "complete", stage: "seed", agentCardSeen: false } as E2EConfig;
const seen = async (p: import("@playwright/test").Page) =>
  (await dbQuery<{ s: unknown }>(p, "select agent_card_seen_at as s from memberships where role = 'owner'"))[0].s;
const stage = async (p: import("@playwright/test").Page) =>
  (await dbQuery<{ s: string }>(p, "select current_stage as s from workspaces"))[0].s;

async function openTabs(context: import("@playwright/test").BrowserContext) {
  const a = await context.newPage();
  const ea = await gotoApp(a, "/", cfg);
  await waitForStorage(a);
  const b = await context.newPage();
  const eb = await gotoApp(b, "/settings", cfg);
  await waitForStorage(b);
  await expect(b.getByRole("heading", { name: /^basics$/i })).toBeVisible();
  return { a, b, errors: [...ea.errors, ...eb.errors] };
}

async function switchStageInSettings(b: import("@playwright/test").Page) {
  await b.getByRole("button", { name: /change stage/i }).click();
  await b.getByRole("radio", { name: /series a\+/i }).check();
  await b.getByRole("button", { name: /^switch$/i }).click();
  await expect(b.getByRole("status")).toContainText(/switched|saved/i);
}

test.describe("Two tabs share one database (issue 128)", () => {
  test("a write in tab A is seen in tab B, and a write in B then keeps A's write (no overwrite)", async ({ context }) => {
    const { a, b, errors } = await openTabs(context);
    expect(await seen(b)).toBeNull();
    await a.getByRole("region", { name: /what the agent does/i }).getByRole("button", { name: /got it/i }).click();
    await expect(a.getByRole("region", { name: /what the agent does/i })).toHaveCount(0);
    await expect.poll(() => seen(b), { timeout: 5000 }).not.toBeNull();
    await switchStageInSettings(b);
    await expect.poll(() => stage(a), { timeout: 5000 }).toBe("series_a_plus");
    expect(await seen(a)).not.toBeNull(); // B's later save did not undo A's
    expect(await seen(b)).not.toBeNull();
    await b.close();
    await a.reload();
    await waitForStorage(a);
    expect(await seen(a)).not.toBeNull();
    expect(await stage(a)).toBe("series_a_plus");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("closing the tab that holds the database hands it to the other tab with nothing lost (DB-108)", async ({ context }) => {
    const { a, b } = await openTabs(context);
    await a.getByRole("region", { name: /what the agent does/i }).getByRole("button", { name: /got it/i }).click();
    await expect(a.getByRole("region", { name: /what the agent does/i })).toHaveCount(0);
    await a.close(); // the first tab opened holds the database
    // D250: a read sent while the database moves to this tab is refused with "Leader changed"
    // (PGlite's multi-tab handoff); the poll asks again until this tab holds it. Firefox, main 60fbe2a.
    await expect.poll(() => seen(b).catch(() => null), { timeout: 10000 }).not.toBeNull();
    await switchStageInSettings(b);
    await expect.poll(() => stage(b), { timeout: 5000 }).toBe("series_a_plus");
    expect(await seen(b)).not.toBeNull();
  });
});
