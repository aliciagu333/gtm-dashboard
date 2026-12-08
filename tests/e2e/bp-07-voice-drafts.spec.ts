import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, waitForStorage, dbQuery, STORAGE_OPEN_TIMEOUT_MS } from "./_support";

// BP-07, lean mode (D197, D200): the Tier 1 control DRAFT.ack ("Keep as is" on an Unverified
// chip; audit row) keeps its own e2e asserting the screen and the database (BR-2). The Tier 2
// controls (VOICE.paste/build/dials, DRAFT.anyway/option/why/regenerate) are covered by the
// unit/acceptance tests and the founder journey ("drafts appear"), so their per-control cases
// were removed here. Plus non-control route and design checks (axe, 320 px reflow).
// The drafts are seeded through the real store (src/lib/app/drafts-e2e.ts) on BP-06's Acme.

const cfg = {
  signin: "success" as const,
  autoSignedIn: true,
  email: "founder@example.com",
  name: "Lane Founder",
  setup: "complete" as const,
  stage: "seed" as const,
  account: "researched" as const,
  drafts: "unverified" as const,
};

async function openDrafts(page: Page) {
  const clean = await gotoApp(page, "/accounts/view", cfg);
  await waitForStorage(page);
  const [acct] = await dbQuery<{ id: string }>(page, "select id from accounts where domain_norm = 'acme.example'");
  await page.goto(`/accounts/view?id=${acct.id}`);
  await waitForStorage(page);
  await expect(page.getByRole("heading", { name: /draft sequence/i })).toBeVisible();
  // D394: WebKit reads the account's drafts in 6-20 s on a loaded runner (D358); wait for the
  // read to finish on the same budget as the database open, then assert as before.
  await expect(page.getByText("Loading drafts…")).toHaveCount(0, { timeout: STORAGE_OPEN_TIMEOUT_MS });
  return clean;
}

test.describe("Draft sequence on the account page (BP-07)", () => {
  test("@ctl:DRAFT.ack Keep as is on an Unverified fact marks it and writes an audit row", async ({ page }) => {
    const clean = await openDrafts(page);
    await expect(page.getByText("Unverified").first()).toBeVisible();
    const ack = page.locator("[data-contract='DRAFT.ack']").first();
    await ack.click(); // @ctl:DRAFT.ack
    await expect(page.getByText(/Kept unverified by/).first()).toBeVisible({ timeout: STORAGE_OPEN_TIMEOUT_MS }); // D394
    const audit = await dbQuery(page, "select 1 from audit_log where action = 'draft.unverified_ack'");
    expect(audit.length).toBe(1);
    const mb = await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies where unverified_ack_by is not null");
    expect(mb[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("the drafts section has no axe violations", async ({ page }) => {
    await openDrafts(page);
    await page.getByRole("button", { name: /why this wording/i }).first().click();
    const results = await new AxeBuilder({ page }).include("[aria-labelledby='drafts-title']").analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("320 px: the drafts reflow with no sideways scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const clean = await openDrafts(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByText(/First email/).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
