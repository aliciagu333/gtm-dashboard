import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-18: pipeline board (Meetings → Pipeline), slip flags, close with reason, proof library. Every
// move works by menu and keyboard (UI-76). E2E config: seedDeals: { count, stalled, won }.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path = "/meetings?view=pipeline") => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const cards = (page: Page) => page.locator("[data-deal-id]");

test("@ctl:PIPE.move Move to stage by menu and by keyboard; no drag needed", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedDeals: { count: 2 } });
  const first = cards(page).first();
  const id = await first.getAttribute("data-deal-id");
  await first.locator("[data-contract='PIPE.move']").click(); // @ctl:PIPE.move
  await page.getByRole("menuitem", { name: /evaluation/i }).click();
  await expect.poll(async () => (await dbQuery<{ stage: string }>(page, `select stage from deals where id = '${id}'`))[0].stage).toBe("evaluation");
  await expect(page.getByRole("status")).toContainText(/Undo/);
  const second = cards(page).nth(1);
  await second.focus();
  await page.keyboard.press("m");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const id2 = await second.getAttribute("data-deal-id");
  await expect.poll(async () => (await dbQuery<{ stage: string }>(page, `select stage from deals where id = '${id2}'`))[0].stage).not.toBe("qualified");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:PIPE.filter.stage the stage chip filters cards and shows the count; empty state when none", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedDeals: { count: 3 } });
  await page.locator("[data-contract='PIPE.filter.stage']").getByRole("button", { name: /qualified/i }).click(); // @ctl:PIPE.filter.stage
  await expect(page.getByText(/\d+ deals?/).first()).toBeVisible();
  await page.locator("[data-contract='PIPE.filter.stage']").getByRole("button", { name: /^won/i }).click();
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByText(/no deals/i)).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:PIPE.close @ctl:PROOF.save close as won with a reason opens proof capture; no reason is refused", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedDeals: { count: 1 } });
  await cards(page).first().locator("[data-contract='PIPE.close']").click(); // @ctl:PIPE.close
  await page.getByRole("menuitem", { name: /close as won/i }).click();
  await page.getByRole("button", { name: /^close/i }).last().click();
  await expect(page.getByRole("alert")).toContainText(/reason/i);
  await page.getByLabel(/reason/i).fill("Pilot cut ramp time in half");
  await page.getByRole("button", { name: /^close/i }).last().click();
  await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from accounts where status in ('won','lost')")).map((r) => r.status)).toEqual(["won"]);
  const form = page.locator("[data-contract='PROOF.save']");
  await form.getByLabel(/metric/i).fill("Ramp time down 40%");
  await form.getByLabel(/quote/i).fill("New hires answered tickets in week one");
  await form.getByRole("button", { name: /save/i }).click(); // @ctl:PROOF.save
  await expect(form.getByRole("alert")).toContainText(/permission/i);
  await form.getByRole("radio", { name: /anonymized/i }).check();
  await form.getByRole("button", { name: /save/i }).click();
  await expect.poll(async () => (await dbQuery<{ permission: string }>(page, "select permission from proof_items")).map((r) => r.permission)).toEqual(["anonymized"]);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:PROOF.permission lowering a permission flags affected drafts", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedDeals: { count: 1, won: 1, proof: "named", draftUsingProof: true } }, "/meetings?view=proof");
  await page.locator("[data-contract='PROOF.permission']").first().selectOption("anonymized"); // @ctl:PROOF.permission
  await expect(page.getByText(/drafts? flagged for review/i)).toBeVisible();
  expect((await dbQuery<{ permission: string }>(page, "select permission from proof_items"))[0].permission).toBe("anonymized");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:SLIP.action a stalled deal shows its reason on Today with one action", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedDeals: { count: 4, stalled: 4 } }, "/");
  const section = page.getByRole("region", { name: /deals that need attention/i });
  await expect(section.locator("[data-deal-id]")).toHaveCount(3);
  await expect(section.getByText(/No dated next step for \d+ days|No meeting for \d+ days|Close date moved/).first()).toBeVisible();
  await section.locator("[data-contract='SLIP.action']").first().click(); // @ctl:SLIP.action
  await expect(page.getByRole("dialog").or(page.getByRole("textbox")).first()).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
