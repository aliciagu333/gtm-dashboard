import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-32 (moved unchanged from bp-32-team.spec.ts, D657; runs once BP-17's meeting kits are on main): shared workspaces on the multi-user fake Drive (D652). E2E config: team: { as: role,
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

test("@ctl:COACH.note @ctl:SHARE.level a coaching note in a kit; a member picks their sharing level", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true }, seedMeeting: { kit: true } }, "/meetings");
  const note = page.locator("[data-contract='COACH.note']");
  await note.getByRole("textbox").fill("Pause after the price, let them talk.");
  await note.getByRole("button", { name: /save/i }).click(); // @ctl:COACH.note
  await expect(page.getByText("Pause after the price, let them talk.")).toBeVisible();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, team: { as: "member", members: true } }, "/settings?section=sharing");
  await p2.locator("[data-contract='SHARE.level']").getByRole("radio", { name: /subject only/i }).check(); // @ctl:SHARE.level
  await expect(p2.getByText(/saved/i).first()).toBeVisible();
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});
