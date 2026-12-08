import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-33: agency client workspaces on the multi-user fake Drive (D661). E2E config: agency: { as:
// "admin" | "owner", clients?: n, signoff?: "active" | "expired", complianceReviewer?: true,
// month?: true }; guest: { email, sharedWith } opens the sign-off page as a guest.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "ops@agency.example.com", name: "Agency Ops" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) x`))[0].n;

test("@ctl:AGENCY.client.new a new client workspace shows 'Nothing can send yet' and a pending Owner", async ({ page }) => {
  const clean = await open(page, { ...signedIn, agency: { as: "admin" } }, "/agency");
  const form = page.locator("[data-contract='AGENCY.client.new']");
  await form.getByLabel(/client name/i).fill("Acme");
  await form.getByLabel(/founder email/i).fill("founder@acme.example");
  await form.getByRole("button", { name: /create/i }).click(); // @ctl:AGENCY.client.new
  await expect(page.getByText(/nothing can send yet/i)).toBeVisible();
  await expect(page.getByText(/waiting for founder@acme\.example/i)).toBeVisible();
  expect(await n(page, "select 1 from memberships where role = 'owner' and status = 'pending'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:SIGNOFF.create @ctl:SIGNOFF.revoke @ctl:SIGNOFF.extend ask for sign-off, then revoke and extend", async ({ page }) => {
  const clean = await open(page, { ...signedIn, agency: { as: "admin", clients: 1 } }, "/settings?section=signoff");
  const c = page.locator("[data-contract='SIGNOFF.create']");
  await c.getByLabel(/guest email/i).fill("cfo@acme.example");
  await c.getByRole("button", { name: /ask for sign-off/i }).click(); // @ctl:SIGNOFF.create
  await expect(page.getByText(/expires/i).first()).toBeVisible();
  expect(await n(page, "select 1 from signoff_shares where revoked_at is null")).toBe(1);
  await page.locator("[data-contract='SIGNOFF.extend']").click(); // @ctl:SIGNOFF.extend
  await expect(page.getByRole("status")).toContainText(/extended/i);
  await page.locator("[data-contract='SIGNOFF.revoke']").click(); // @ctl:SIGNOFF.revoke
  await expect.poll(() => n(page, "select 1 from signoff_shares where revoked_at is not null")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:SIGNOFF.decide the guest decides each item and sees a thank-you; a wrong account is told plainly", async ({ page }) => {
  const clean = await open(page, { signin: "success", autoSignedIn: true, email: "cfo@acme.example", name: "CFO", guest: { sharedWith: "cfo@acme.example" } }, "/signoff");
  await expect(page.getByRole("button", { name: /approve/i }).first()).toBeVisible();
  const page2 = await page.context().newPage();
  const clean2 = await open(page2, { signin: "success", autoSignedIn: true, email: "someone@else.example", name: "Other", guest: { sharedWith: "cfo@acme.example" } }, "/signoff");
  await expect(page2.getByText("This sign-off was shared with another address")).toBeVisible();
  const items = page.locator("[data-contract='SIGNOFF.decide']");
  for (let i = 0; i < 3; i++) await items.nth(i).getByRole("radio", { name: /approve/i }).check();
  await page.getByRole("button", { name: /submit/i }).click(); // @ctl:SIGNOFF.decide
  await expect(page.getByText(/thank you/i)).toBeVisible();
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:ATTN.open @ctl:REPORT.open the cross-client list shows counts and opens a client; its report has only its data", async ({ page }) => {
  const clean = await open(page, { ...signedIn, agency: { as: "admin", clients: 3 } }, "/agency");
  const rows = page.locator("[data-contract='ATTN.open']");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText(/\d+/);
  await rows.first().click(); // @ctl:ATTN.open
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/client/i);
  await page.locator("[data-contract='REPORT.open']").click(); // @ctl:REPORT.open
  await expect(page.getByRole("region", { name: /weekly report/i })).toContainText(/\d+ of \d+/);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:AGENCY.hide hiding reply categories; opt-out stays visible and cannot be hidden", async ({ page }) => {
  const clean = await open(page, { ...signedIn, agency: { as: "admin", clients: 1 } }, "/settings?section=client-view");
  const h = page.locator("[data-contract='AGENCY.hide']");
  await h.getByRole("checkbox", { name: /not now/i }).check(); // @ctl:AGENCY.hide
  await expect(h.getByRole("checkbox", { name: /opt-out/i })).toBeDisabled();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  expect(await n(page, "select 1 from audit_log where action like '%hide%'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:COMPLY.toggle @ctl:COMPLY.review the Owner turns on review; a flagged reviewer marks Claims OK and has no Approve", async ({ page }) => {
  const clean = await open(page, { ...signedIn, email: "founder@acme.example", agency: { as: "owner", clients: 1 } }, "/settings?section=workspace");
  await page.locator("[data-contract='COMPLY.toggle']").getByRole("switch").click(); // @ctl:COMPLY.toggle
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, agency: { as: "admin", clients: 1, complianceReviewer: true }, seedDraft: { ownedByMe: false } }, "/drafts");
  await expect(p2.getByRole("button", { name: /^approve/i })).toHaveCount(0);
  await p2.locator("[data-contract='COMPLY.review']").first().getByRole("button", { name: /claims ok/i }).click(); // @ctl:COMPLY.review
  await expect(p2.getByText(/sent to the owner|moved to the owner/i)).toBeVisible();
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:BILL.statement the usage statement shows counts and AI cost as information; the invoice downloads", async ({ page }) => {
  const clean = await open(page, { ...signedIn, agency: { as: "admin", clients: 1, month: true } }, "/agency/billing");
  const st = page.locator("[data-contract='BILL.statement']");
  await expect(st.getByText("paid with your own key, not billed")).toBeVisible();
  await expect(page.getByText(/card|pay now/i)).toHaveCount(0);
  const dl = page.waitForEvent("download");
  await st.getByRole("button", { name: /download invoice/i }).click(); // @ctl:BILL.statement
  expect((await dl).suggestedFilename()).toMatch(/^\d{6}-[\w-]+-\d+/);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
