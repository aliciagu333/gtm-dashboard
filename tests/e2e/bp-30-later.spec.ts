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
  await key.getByLabel(/key/i).fill(["fx", "good", "key"].join("-"));
  await key.getByRole("button", { name: /save/i }).click();
  await expect(key.getByText(/connected/i)).toBeVisible();
  await page.goto("/accounts");
  await page.locator("[data-contract='ENRICH.run']").first().click(); // @ctl:ENRICH.run
  await expect(page.getByText(/estimate/i).first()).toBeVisible();
  await page.getByRole("button", { name: /^start/i }).click();
  await expect.poll(() => n(page, "select 1 from sources where provenance = 'vendor:fixture'")).toBeGreaterThan(0);
  expect(await n(page, "select 1 from audit_log where action like 'enrich.%'")).toBeGreaterThan(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:REC.setting @ctl:REC.consent @ctl:REC.upload recording is off by default; consent enables upload; audio says it is not turned into text", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { held: true } }, "/meetings");
  await expect(page.locator("[data-contract='REC.upload']")).toHaveCount(0);
  await page.goto("/settings?section=meetings");
  const setting = page.locator("[data-contract='REC.setting']");
  await expect(setting.getByRole("switch")).not.toBeChecked();
  await setting.getByRole("switch").click(); // @ctl:REC.setting
  await page.goto("/meetings");
  const upload = page.locator("[data-contract='REC.upload']");
  await expect(upload).toBeDisabled();
  await page.locator("[data-contract='REC.consent']").getByRole("checkbox", { name: /everyone on this call agreed to recording/i }).check(); // @ctl:REC.consent
  await expect(upload).toBeEnabled();
  await page.locator("input[type='file']").setInputFiles({ name: "call.m4a", mimeType: "audio/mp4", buffer: Buffer.alloc(2048) });
  await upload.click(); // @ctl:REC.upload
  await expect(page.getByText(/not turned into text/i)).toBeVisible();
  expect(await n(page, "select 1 from call_consents")).toBe(1);
  expect(await n(page, "select 1 from meeting_recordings where kind = 'media'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:REHEARSE.start practising a meeting opens a chat built from the kit", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { kit: true } }, "/meetings");
  await page.locator("[data-contract='REHEARSE.start']").first().click(); // @ctl:REHEARSE.start
  await expect(page.getByText("built from the kit only; no past calls yet")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /your reply|message/i })).toBeVisible();
  expect(await n(page, "select 1 from rehearsal_sessions")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
