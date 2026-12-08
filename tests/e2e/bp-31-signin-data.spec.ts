import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-31: "Only allow accounts from {domain}" (D640) and "Where your data lives" (D641).
// E2E config: hd sets the fake userinfo `hd` claim for the signed-in account.

const base = { signin: "success" as const, autoSignedIn: true, name: "Lane Founder" };
type Cfg = typeof base & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};

test("@ctl:SIGNIN.domain turning on the domain rule saves for a matching account and refuses a personal account", async ({ page }) => {
  const clean = await open(page, { ...base, email: "founder@acme.example", hd: "acme.example" }, "/settings?section=sign-in");
  const ctl = page.locator("[data-contract='SIGNIN.domain']");
  await ctl.getByLabel(/domain/i).fill("acme.example");
  await ctl.getByRole("switch", { name: /only allow accounts from/i }).click(); // @ctl:SIGNIN.domain
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await expect.poll(async () => JSON.stringify(await dbQuery(page, "select value from settings_local"))).toContain("acme.example");
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action like '%domain%'"))[0].n).toBe(1);
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...base, email: "founder.personal@gmail.com" }, "/settings?section=sign-in");
  const ctl2 = p2.locator("[data-contract='SIGNIN.domain']");
  await ctl2.getByLabel(/domain/i).fill("acme.example");
  await ctl2.getByRole("switch", { name: /only allow accounts from/i }).click();
  // Next's own (empty) route announcer is also role="alert": scope to the control (D644).
  await expect(ctl2.getByRole("alert")).toContainText(/acme\.example/);
  // The refusal changes nothing: still one audit row and the same saved rule (Tier 1, D644).
  expect((await dbQuery<{ n: number }>(p2, "select count(*)::int as n from audit_log where action like '%domain%'"))[0].n).toBe(1);
  expect(JSON.stringify(await dbQuery(p2, "select value from settings_local where name = 'signin.domain_restriction'"))).toContain("acme.example");
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:DATA.where the data location list shows each store and what it holds", async ({ page }) => {
  const clean = await open(page, { ...base, email: "founder@example.com" }, "/settings?section=your-data");
  await page.locator("[data-contract='DATA.where']").click(); // @ctl:DATA.where
  const list = page.getByRole("region", { name: /where your data lives/i });
  for (const store of [/this device/i, /google drive/i, /gmail/i, /anthropic/i]) await expect(list.getByText(store).first()).toBeVisible();
  await expect(list.getByText(/loads only, sends nothing/i).first()).toBeVisible();
  await expect(list.getByText(/export to move/i)).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
