import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-32 (moved unchanged from bp-32-team.spec.ts, D657; runs once BP-08's review queue is on main): shared workspaces on the multi-user fake Drive (D652). E2E config: team: { as: role,
// members: true (Admin, Member, Viewer seeded), workspaces?: n, ownerPending?: true }, firstRun: true.
// The real three-account check is the needs-alicia step; these drive every control on the fake.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) x`))[0].n;
const people = (page: Page) => page.getByRole("region", { name: /people/i });

test("@ctl:DRAFT.propose a Member proposes; the Owner would see Approve instead", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "member", members: true }, seedDraft: { ownedByMe: true } }, "/"); // D668: the review queue is on Today ("/"); there is no /drafts route
  await expect(page.getByRole("button", { name: /^approve/i })).toHaveCount(0);
  await page.locator("[data-contract='DRAFT.propose']").first().click(); // @ctl:DRAFT.propose
  await expect(page.getByText(/waiting for/i).first()).toBeVisible();
  expect(await n(page, "select 1 from owner_requests where status = 'waiting'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("a Viewer's home is read-only and holds no bodies while redaction is on", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "viewer", members: true }, seedDraft: { body: "DRAFT-BODY-SECRET" } }, "/");
  await expect(page.getByText(/view-only/i).first()).toBeVisible();
  await expect(page.getByText("DRAFT-BODY-SECRET")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /approve|propose|edit/i })).toHaveCount(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
