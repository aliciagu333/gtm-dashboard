import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-30: split unchanged from bp-30-later.spec.ts (D634): these need BP-17's /meetings page
// (needsProvider BP-17).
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

test("@ctl:REC.setting @ctl:REC.consent @ctl:REC.upload recording is off by default; consent enables upload; audio says it is not turned into text", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { held: true } }, "/meetings");
  await expect(page.locator("[data-contract='REC.upload']")).toHaveCount(0);
  await page.goto("/settings?section=meetings");
  await waitForStorage(page); // D667: as every other spec does after a navigation
  const setting = page.locator("[data-contract='REC.setting']");
  await expect(setting.getByRole("switch")).not.toBeChecked();
  await setting.getByRole("switch").click(); // @ctl:REC.setting
  // D667: wait for the saved switch before leaving the page; navigating at once dropped the in-flight write.
  await expect(setting.getByRole("status")).toHaveText(/recording is on/i);
  await page.goto("/meetings");
  await waitForStorage(page);
  const upload = page.locator("[data-contract='REC.upload']");
  await expect(upload).toBeDisabled();
  await page.locator("[data-contract='REC.consent']").getByRole("checkbox", { name: /everyone on this call agreed to recording/i }).check(); // @ctl:REC.consent
  await expect(upload).toBeEnabled();
  await page.locator("input[type='file']").setInputFiles({ name: "call.m4a", mimeType: "audio/mp4", buffer: Buffer.alloc(2048) });
  await upload.click(); // @ctl:REC.upload
  // D225: the hint above the button already says "not turned into text", so waiting on that text
  // passed before the upload finished and the row was read too early. Wait on the upload's own status.
  await expect(page.locator("section", { has: upload }).getByRole("status")).toHaveText(/kept on this device.*not turned into text/i);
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
