import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-29: saved views, bulk triage (never approve or send), notification toggles (D620, D621).
// E2E config (D628): setup "complete" at seed stage with the "triage" accounts fixture: Triage 1..4
// before approval and Sending 1..2 already in sequence (they must be refused). BP-05b's list
// filters are selects, so the saved view uses its "Evidence strength" filter.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
const withAccounts = { setup: "complete", stage: "seed", accounts: "triage" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};

test("@ctl:VIEW.save saving a view lists it and reopening applies the same filters", async ({ page }) => {
  const clean = await open(page, { ...signedIn, ...withAccounts }, "/accounts");
  await page.getByLabel(/evidence strength/i).selectOption("Strong");
  await page.locator("[data-contract='VIEW.save']").click(); // @ctl:VIEW.save
  await page.getByLabel(/view name/i).fill("Strong only");
  await page.getByRole("button", { name: /^save/i }).last().click();
  await expect(page.getByRole("link", { name: "Strong only" }).or(page.getByRole("button", { name: "Strong only" })).first()).toBeVisible();
  const rows = await dbQuery<{ name: string; filters: Record<string, unknown> }>(page, "select name, filters from saved_views");
  expect(rows.map((r) => r.name)).toEqual(["Strong only"]);
  expect(rows[0].filters).toEqual({ strength: "Strong" });
  await page.goto("/accounts");
  await expect(page.getByLabel(/evidence strength/i)).toHaveValue("");
  await page.getByRole("link", { name: "Strong only" }).or(page.getByRole("button", { name: "Strong only" })).first().click();
  await expect(page.getByLabel(/evidence strength/i)).toHaveValue("Strong");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BULK.triage bulk Later applies, lists refused rows and never offers approve or send", async ({ page }) => {
  const clean = await open(page, { ...signedIn, ...withAccounts }, "/accounts");
  await page.getByRole("checkbox", { name: /select all/i }).check();
  const menu = page.locator("[data-contract='BULK.triage']");
  await menu.click(); // @ctl:BULK.triage
  await expect(page.getByRole("menuitem", { name: /approve|send|mark sent/i })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /later/i }).click();
  await expect(page.getByRole("status")).toContainText(/4 .*later/i);
  await expect(page.getByText(/2 (rows )?(were )?not changed|couldn't be changed/i)).toBeVisible();
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from accounts where snoozed_until is not null"))[0].n).toBe(4);
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from sends"))[0].n).toBe(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BULK.triage.cancel cancelling the skip step closes it and changes nothing", async ({ page }) => {
  const clean = await open(page, { ...signedIn, ...withAccounts }, "/accounts");
  const before = await dbQuery<{ id: string; status: string; snoozed_until: string | null }>(page, "select id, status, snoozed_until from accounts order by id");
  const auditBefore = (await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n;
  await page.getByRole("checkbox", { name: /select all/i }).check();
  await page.locator("[data-contract='BULK.triage']").first().click();
  await page.getByRole("menuitem", { name: /skip/i }).click();
  await expect(page.getByLabel(/reason for skipping/i)).toBeVisible();
  await page.locator("[data-contract='BULK.triage.cancel']").click(); // @ctl:BULK.triage.cancel
  await expect(page.getByLabel(/reason for skipping/i)).toHaveCount(0);
  await expect(page.locator("[data-contract='BULK.triage.cancel']")).toHaveCount(0);
  expect(await dbQuery(page, "select id, status, snoozed_until from accounts order by id")).toEqual(before);
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n).toBe(auditBefore);
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from sends"))[0].n).toBe(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:NOTIF.toggle per-type toggles save; safety alerts stay on and say why; pause keeps the digest", async ({ page }) => {
  const clean = await open(page, { ...signedIn }, "/settings?section=notifications");
  const panel = page.locator("[data-contract='NOTIF.toggle']");
  await panel.getByRole("switch", { name: /meeting in 2 hours/i }).click(); // @ctl:NOTIF.toggle
  // D628: scoped to the panel (Settings also says "No key saved yet"); the row may not exist yet.
  await expect(panel.getByRole("status")).toHaveText(/saved/i);
  await expect.poll(async () => JSON.stringify((await dbQuery<{ value: unknown }>(page, "select value from notif_prefs"))[0]?.value ?? null)).toMatch(/"meeting_soon":\s*false/);
  const optOut = panel.getByRole("switch", { name: /opt-out/i });
  await expect(optOut).toBeChecked();
  await expect(optOut).toBeDisabled();
  await expect(panel.getByText(/always on|can't be turned off/i).first()).toBeVisible();
  await panel.getByRole("button", { name: /pause real-time, keep digest/i }).click();
  await expect(panel.getByText(/paused until/i)).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
