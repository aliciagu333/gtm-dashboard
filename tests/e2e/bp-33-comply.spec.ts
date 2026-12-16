import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// BP-33: the compliance-review switch and the reviewer's Claims OK on /drafts, split from
// bp-33-agency.spec.ts unchanged because /drafts arrives with BP-08 (needsProvider, D666).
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

test("@ctl:COMPLY.toggle @ctl:COMPLY.review the Owner turns on review; a flagged reviewer marks Claims OK and has no Approve", async ({ page }) => {
  const clean = await open(page, { ...signedIn, email: "founder@acme.example", agency: { as: "owner", clients: 1 } }, "/settings?section=workspace");
  await page.locator("[data-contract='COMPLY.toggle']").getByRole("switch").click(); // @ctl:COMPLY.toggle
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, agency: { as: "admin", clients: 1, complianceReviewer: true }, seedDraft: { ownedByMe: false } }, "/"); // D668: the review queue is on Today ("/"); there is no /drafts route
  await expect(p2.getByRole("button", { name: /^approve/i })).toHaveCount(0);
  await p2.locator("[data-contract='COMPLY.review']").first().getByRole("button", { name: /claims ok/i }).click(); // @ctl:COMPLY.review
  await expect(p2.getByText(/sent to the owner|moved to the owner/i)).toBeVisible();
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});
