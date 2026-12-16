import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-27 (tests-first, moved verbatim from bp-27-kit-pipeline.spec.ts, D606): lookalikes enter as
// universe accounts only after the estimate is confirmed. The confirm runs BP-25's universe
// insert path, which is not merged yet: this spec is in tests/ci-exclusions.json needsProvider
// (provider BP-25) and runs on main once BP-25 is passing.

const base = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder", setup: "complete", stage: "seed" };
type Seed = { kit?: { stage: string; seller?: "enterprise" | "smb" } };
const open = async (page: Page, path: string, seedBp27: Seed, extra: Record<string, unknown> = {}) => {
  const clean = await gotoApp(page, path, { ...base, ...extra, seedBp27 } as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`))[0].n;
const openKit = async (page: Page) => page.locator("[data-contract='MEET.open_prep']").first().click();

test.describe("Stage artifacts (F-S6-11)", () => {
  test("@ctl:LOOKALIKE.send lookalikes enter as universe accounts only after the estimate is confirmed", async ({ page }) => {
    const clean = await open(page, "/meetings", { kit: { stage: "handoff" } });
    await openKit(page);
    await page.locator("[data-contract='ART.open']").filter({ hasText: /lookalike/i }).click();
    const universe0 = await n(page, "select 1 from accounts where status = 'universe'");
    await page.locator("[data-contract='LOOKALIKE.send']").click(); // @ctl:LOOKALIKE.send
    const estimate = page.getByRole("dialog", { name: /estimate/i });
    await expect(estimate).toContainText(/\$\d/);
    expect(await n(page, "select 1 from accounts where status = 'universe'")).toBe(universe0); // nothing before confirm
    await estimate.getByRole("button", { name: /start|confirm/i }).click();
    await expect(page.getByRole("status")).toContainText(/queued for research/i);
    await expect.poll(() => n(page, "select 1 from accounts where status = 'universe'")).toBeGreaterThan(universe0);
    expect(await n(page, "select 1 from jobs where kind like 'research%'")).toBeGreaterThanOrEqual(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
