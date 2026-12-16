import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-30: data sources (fixture vendor injected for e2e only, D630), consented recordings (D631) and
// rehearsal (D632). E2E config: fixtureVendor: true injects the test-only vendor; seedMeeting: { held, kit }.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) x`))[0].n;

test("production data sources list no vendor and show the CSV import", async ({ page }) => {
  const clean = await open(page, { ...signedIn }, "/settings?section=data-sources");
  await expect(page.getByText("No data vendors are connected yet")).toBeVisible();
  await expect(page.locator("[data-contract='ENRICH.key']")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /import.*csv/i }).or(page.getByRole("link", { name: /import.*csv/i })).first()).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:ENRICH.key @ctl:ENRICH.run a fixture vendor key connects; Enrich shows the estimate then stores sourced evidence", async ({ page }) => {
  const clean = await open(page, { ...signedIn, fixtureVendor: true, seedAccounts: { count: 1 } }, "/settings?section=data-sources");
  const key = page.locator("[data-contract='ENRICH.key']");
  await key.getByLabel(/key/i).fill("fx-wrong");
  await key.getByRole("button", { name: /save/i }).click(); // @ctl:ENRICH.key
  // D233: each save clears the field when it finishes, so the next key is typed only after that;
  // otherwise a slow first save emptied the good key and the run used the wrong one.
  await expect(key.getByLabel(/key/i)).toHaveValue("");
  await expect.poll(() => n(page, "select 1 from audit_log where action = 'enrich.key_saved'")).toBe(1);
  await key.getByLabel(/key/i).fill(["fx", "good", "key"].join("-"));
  await key.getByRole("button", { name: /save/i }).click();
  await expect.poll(() => n(page, "select 1 from audit_log where action = 'enrich.key_saved'")).toBe(2);
  await expect(key.getByText(/connected/i)).toBeVisible();
  await page.goto("/accounts");
  await waitForStorage(page);
  await page.locator("[data-contract='ENRICH.run']").first().click(); // @ctl:ENRICH.run
  // D229: the Enrich estimate itself and a button named exactly Start (Accounts has other estimates).
  await expect(page.getByText(/^estimate: 1 account/i)).toBeVisible();
  await page.getByRole("button", { name: /^start$/i }).click();
  await expect.poll(() => n(page, "select 1 from sources where provenance = 'vendor:fixture'")).toBeGreaterThan(0);
  expect(await n(page, "select 1 from audit_log where action like 'enrich.%'")).toBeGreaterThan(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
