import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-17: Meetings page, kit view, outcome card, ladder and design-partner terms. Each row asserts
// the screen and the database (BR-2); nothing is sent. E2E config for the in-browser fakes:
//   seedMeeting: { stage, held, kit: true|"building"|"partial" }   a meeting on an account in `meeting`

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path = "/meetings") => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};

test("@ctl:MEET.open_prep @ctl:KIT.section the kit opens with Say this first; sections show sources or No history yet", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { stage: "seed", kit: true } });
  await page.locator("[data-contract='MEET.open_prep']").first().click(); // @ctl:MEET.open_prep
  const kit = page.getByRole("region", { name: /prep|kit/i });
  await expect(kit.getByRole("heading").first()).toHaveText(/Say this/);
  const section = kit.locator("[data-contract='KIT.section']").first();
  await section.click(); // @ctl:KIT.section
  await expect(kit.getByText(/Source:|No history yet/).first()).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("a partial kit is labelled and still opens", async ({ page }) => {
  await open(page, { ...signedIn, seedMeeting: { stage: "seed", kit: "partial" } });
  await page.locator("[data-contract='MEET.open_prep']").first().click();
  await expect(page.getByText("partial — missing fresh news")).toBeVisible();
});

test("@ctl:OUTCOME.paste @ctl:OUTCOME.confirm paste notes, confirm: card closes, follow-up draft queued, nothing sent", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { stage: "seed", held: true } });
  await page.locator("[data-contract='OUTCOME.paste']").first().click(); // @ctl:OUTCOME.paste
  await page.getByRole("textbox", { name: /notes|transcript/i }).fill("Agreed a working session with the support lead next Friday.");
  await page.getByRole("button", { name: /use these notes|prefill/i }).click();
  await expect(page.getByLabel(/next step/i)).not.toHaveValue("");
  await page.locator("[data-contract='OUTCOME.confirm']").click(); // @ctl:OUTCOME.confirm
  await expect.poll(async () => (await dbQuery(page, "select * from meeting_outcomes where confirmed")).length).toBe(1);
  expect(await dbQuery(page, "select * from sends where status <> 'cancelled'")).toEqual([]);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("OUTCOME.confirm with no next step and no close reason is refused with the reason", async ({ page }) => {
  await open(page, { ...signedIn, seedMeeting: { stage: "seed", held: true } });
  await page.getByLabel(/next step/i).fill("");
  await page.locator("[data-contract='OUTCOME.confirm']").click();
  await expect(page.getByRole("alert")).toContainText(/next step|close reason/i);
  expect(await dbQuery(page, "select * from meeting_outcomes where confirmed")).toEqual([]);
});

test("@ctl:OUTCOME.noshow They didn't show marks the meeting no_show", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { stage: "seed", held: true } });
  await page.locator("[data-contract='OUTCOME.noshow']").first().click(); // @ctl:OUTCOME.noshow
  await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from meetings"))[0].status).toBe("no_show");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:LADDER.rung @ctl:PARTNER.terms.edit pre-seed: a rung is required to confirm; partner terms save", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedMeeting: { stage: "pre_seed", held: true } });
  await page.locator("[data-contract='OUTCOME.confirm']").click();
  await expect(page.getByRole("alert")).toContainText(/rung/i);
  await page.locator("[data-contract='LADDER.rung']").getByRole("radio", { name: /intro/i }).check(); // @ctl:LADDER.rung
  await page.locator("[data-contract='OUTCOME.confirm']").click();
  await expect.poll(async () => (await dbQuery<{ ladder_rung: string }>(page, "select ladder_rung from meeting_outcomes where confirmed")).map((r) => r.ladder_rung)).toEqual(["intro"]);
  await page.locator("[data-contract='PARTNER.terms.edit']").click(); // @ctl:PARTNER.terms.edit
  await page.getByLabel(/teams/i).fill("6");
  await page.getByRole("button", { name: /save/i }).click();
  await expect(page.getByText(/6 teams|Teams: 6/)).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
