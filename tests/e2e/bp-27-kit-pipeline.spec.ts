import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-27 (tests-first, tests-ahead draft): Ask the kit, stage artifacts, lookalikes, slip-threshold
// editing, win/loss answers and Apply to ICP, stage-pattern flag actions. One test per contract row
// (@ctl:<ID>), each asserting the screen AND the database (BR-2). Nothing is ever sent.
//
// E2E config the in-browser fakes honour (never in production; the builder adds it next to BP-04b's
// `setup` / `stage` flags and BP-17's `seedMeeting`):
//   setup: "complete", stage, cycle                      BP-04b setup through the real actions (cycle default "3_6m")
//   seedBp27.kit: { stage: <kit key>, seller?: "enterprise" | "smb" }   a booked meeting on an opportunity with that kit built
//   seedBp27.askAnswer: "cited" | "unanswerable"         the fake Anthropic's reply to Ask the kit
//   seedBp27.costCapSpent: true                          today's cost cap already used up (BP-03d ledger)
//   seedBp27.closedDeal: { daysAgo: number, confirmed?: true }   a won deal decided that many days ago (win/loss pending, or confirmed with a suggestion)
//   seedBp27.patternDeals: 5                              five decided deals through the same kit stages (a seed workspace)

const base = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder", setup: "complete", stage: "seed" };
type Seed = {
  kit?: { stage: string; seller?: "enterprise" | "smb" };
  askAnswer?: "cited" | "unanswerable";
  costCapSpent?: boolean;
  closedDeal?: { daysAgo: number; confirmed?: true };
  patternDeals?: number;
};
const open = async (page: Page, path: string, seedBp27: Seed, extra: Record<string, unknown> = {}) => {
  const clean = await gotoApp(page, path, { ...base, ...extra, seedBp27 } as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`))[0].n;
const noSends = async (page: Page) => expect(await n(page, "select 1 from sends")).toBe(0);
const openKit = async (page: Page) => page.locator("[data-contract='MEET.open_prep']").first().click();

test.describe("Ask the kit (F-S6-12)", () => {
  test("@ctl:KIT.ask an answer with a source link; a run row and a question row are written", async ({ page }) => {
    const clean = await open(page, "/meetings", { kit: { stage: "technical_security" }, askAnswer: "cited" });
    await openKit(page);
    const runs0 = await n(page, "select 1 from agent_runs");
    await page.getByRole("textbox", { name: /ask the kit/i }).fill("How big is their support team?");
    await page.locator("[data-contract='KIT.ask']").click(); // @ctl:KIT.ask
    const answer = page.getByRole("region", { name: /answer/i });
    await expect(answer.getByRole("link").first()).toBeVisible();
    await expect.poll(() => n(page, "select 1 from kit_questions where not unanswerable")).toBe(1);
    expect(await n(page, "select 1 from agent_runs")).toBeGreaterThan(runs0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("KIT.ask a question the sources can't answer says so and is stored as unanswerable", async ({ page }) => {
    await open(page, "/meetings", { kit: { stage: "pilot" }, askAnswer: "unanswerable" });
    await openKit(page);
    await page.getByRole("textbox", { name: /ask the kit/i }).fill("What is their exact budget?");
    await page.locator("[data-contract='KIT.ask']").click();
    await expect(page.getByText("I can't answer that from your sources")).toBeVisible();
    await expect.poll(() => n(page, "select 1 from kit_questions where unanswerable")).toBe(1);
  });

  test("KIT.ask over the cost cap is refused with the reason before any model call", async ({ page }) => {
    await open(page, "/meetings", { kit: { stage: "pilot" }, askAnswer: "cited", costCapSpent: true });
    await openKit(page);
    const runs0 = await n(page, "select 1 from agent_runs");
    await page.getByRole("textbox", { name: /ask the kit/i }).fill("How big is their support team?");
    await page.locator("[data-contract='KIT.ask']").click();
    await expect(page.getByRole("alert")).toContainText(/cost cap|daily (spending )?(cap|limit)/i);
    expect(await n(page, "select 1 from agent_runs")).toBe(runs0);
  });
});

test.describe("Stage artifacts (F-S6-11)", () => {
  test("@ctl:ART.open the mutual action plan opens from the pilot kit as an editable draft; the edit is saved", async ({ page }) => {
    const clean = await open(page, "/meetings", { kit: { stage: "pilot" } });
    await openKit(page);
    const audit0 = await n(page, "select 1 from audit_log");
    await page.locator("[data-contract='ART.open']").filter({ hasText: /mutual action plan/i }).click(); // @ctl:ART.open
    const editor = page.getByRole("textbox", { name: /mutual action plan/i });
    await expect(editor).toBeEditable();
    await editor.fill("Week 1: kickoff with the support lead.");
    await page.getByRole("button", { name: /^save/i }).click();
    await expect(page.getByRole("status")).toContainText(/saved/i);
    await page.reload();
    await waitForStorage(page);
    await openKit(page);
    await page.locator("[data-contract='ART.open']").filter({ hasText: /mutual action plan/i }).click();
    await expect(page.getByRole("textbox", { name: /mutual action plan/i })).toHaveValue(/Week 1: kickoff with the support lead\./);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    await noSends(page);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("ART.open the consent script shows its source, its date and 'check current law'", async ({ page }) => {
    await open(page, "/meetings", { kit: { stage: "technical_security", seller: "enterprise" } });
    await openKit(page);
    await expect(page.getByRole("region", { name: /enterprise pack/i })).toBeVisible();
    await page.locator("[data-contract='ART.open']").filter({ hasText: /consent script/i }).click();
    await expect(page.getByText(/check current law/i)).toBeVisible();
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}|[A-Z][a-z]+ \d{1,2}, \d{4}/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /source/i }).first()).toBeVisible();
    await noSends(page);
  });

  test("@ctl:LOOKALIKE.send lookalikes enter as universe accounts only after the estimate is confirmed", async ({ page }) => {
    const clean = await open(page, "/meetings", { kit: { stage: "handoff" } });
    await openKit(page);
    await page.locator("[data-contract='ART.open']").filter({ hasText: /lookalike/i }).click();
    const universe0 = await n(page, "select 1 from accounts where status = 'universe'");
    await page.locator("[data-contract='LOOKALIKE.send']").click(); // @ctl:LOOKALIKE.send
    const estimate = page.getByRole("dialog", { name: /estimate/i });
    await expect(estimate).toContainText(/\$\d/);
    expect(await n(page, "select 1 from accounts where status = 'universe'")).toBe(universe0); // nothing before confirm
    await estimate.getByRole("button", { name: /start|confirm/i }).click();
    await expect(page.getByRole("status")).toContainText(/queued for research/i);
    await expect.poll(() => n(page, "select 1 from accounts where status = 'universe'")).toBeGreaterThan(universe0);
    expect(await n(page, "select 1 from jobs where kind like 'research%'")).toBeGreaterThanOrEqual(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("LOOKALIKE.send over the cost cap is refused with the reason; nothing is added", async ({ page }) => {
    await open(page, "/meetings", { kit: { stage: "handoff" }, costCapSpent: true });
    await openKit(page);
    await page.locator("[data-contract='ART.open']").filter({ hasText: /lookalike/i }).click();
    const universe0 = await n(page, "select 1 from accounts where status = 'universe'");
    await page.locator("[data-contract='LOOKALIKE.send']").click();
    await page.getByRole("dialog", { name: /estimate/i }).getByRole("button", { name: /start|confirm/i }).click();
    await expect(page.getByRole("alert")).toContainText(/cost cap|daily (spending )?(cap|limit)/i);
    expect(await n(page, "select 1 from accounts where status = 'universe'")).toBe(universe0);
  });
});

test.describe("Settings → Pipeline: slip thresholds (F-S6-08)", () => {
  const rule = async (page: Page, key: string) =>
    Number((await dbQuery<{ value: number }>(page, "select value::numeric as value from stage_rules where key = $1 order by effective_from desc nulls last limit 1", [key]))[0]?.value);

  test("@ctl:SLIP.edit saves whole days as our estimate; an invalid value gets a field message and nothing changes", async ({ page }) => {
    const clean = await open(page, "/settings", {}, { cycle: "3_6m" });
    const section = page.getByRole("region", { name: /pipeline/i });
    await expect(section.getByText(/our estimate/i).first()).toBeVisible();
    const field = section.getByLabel(/no meeting/i);
    await field.fill("91");
    await section.locator("[data-contract='SLIP.edit']").click(); // @ctl:SLIP.edit
    await expect(section.getByText(/1[^0-9]+90/)).toBeVisible();
    expect(await rule(page, "slip_no_meeting_days")).toBe(14);
    const audit0 = await n(page, "select 1 from audit_log");
    await field.fill("21");
    await section.locator("[data-contract='SLIP.edit']").click();
    await expect(page.getByRole("status")).toContainText(/saved|applied/i);
    await expect.poll(() => rule(page, "slip_no_meeting_days")).toBe(21);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SLIP.reset Reset to defaults shows and stores the sales cycle's values", async ({ page }) => {
    const clean = await open(page, "/settings", {}, { cycle: "3_6m" });
    const section = page.getByRole("region", { name: /pipeline/i });
    await section.getByLabel(/no meeting/i).fill("45");
    await section.locator("[data-contract='SLIP.edit']").click();
    await expect.poll(() => rule(page, "slip_no_meeting_days")).toBe(45);
    const audit0 = await n(page, "select 1 from audit_log");
    await section.locator("[data-contract='SLIP.reset']").click(); // @ctl:SLIP.reset
    await expect(section.getByLabel(/no meeting/i)).toHaveValue("14");
    await expect.poll(() => rule(page, "slip_no_meeting_days")).toBe(14);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Win/loss and stage patterns (F-S6-16, F-S6-17)", () => {
  test("@ctl:WINLOSS.answer answers and Confirm: the record shows on the deal, one objection row, an audit row", async ({ page }) => {
    const clean = await open(page, "/meetings?filter=pipeline", { closedDeal: { daysAgo: 0 } });
    const card = page.getByRole("region", { name: /win\/loss/i });
    await expect(card).toBeVisible();
    await card.getByLabel(/nearly stopped/i).fill("Security review took three weeks");
    await card.getByLabel(/why now/i).fill("Their support team doubled");
    const audit0 = await n(page, "select 1 from audit_log");
    await card.locator("[data-contract='WINLOSS.answer']").filter({ hasText: /confirm/i }).click(); // @ctl:WINLOSS.answer
    await expect(page.getByText(/win\/loss.*(confirmed|recorded)/i).first()).toBeVisible();
    await expect.poll(() => n(page, "select 1 from winloss_records where status = 'confirmed'")).toBe(1);
    expect(await n(page, "select 1 from objections where source = 'winloss'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("WINLOSS.answer a deal decided 45 days ago shows skipped at this open", async ({ page }) => {
    await open(page, "/meetings?filter=pipeline", { closedDeal: { daysAgo: 45 } });
    await expect(page.getByText(/win\/loss.*skipped|skipped/i).first()).toBeVisible();
    expect(await n(page, "select 1 from winloss_records where status = 'skipped'")).toBe(1);
  });

  test("@ctl:WINLOSS.icp Apply to ICP opens the rubric editor filled in; the config version changes only on Save there", async ({ page }) => {
    const clean = await open(page, "/meetings?filter=pipeline", { closedDeal: { daysAgo: 2, confirmed: true } });
    const v0 = await n(page, "select 1 from agent_configs");
    await page.locator("[data-contract='WINLOSS.icp']").click(); // @ctl:WINLOSS.icp
    await expect(page).toHaveURL(/settings/);
    const save = page.locator("[data-contract='SETTINGS.defaults.save']").first();
    await expect(save).toBeVisible();
    expect(await n(page, "select 1 from agent_configs")).toBe(v0);
    await save.click();
    await expect.poll(() => n(page, "select 1 from agent_configs")).toBe(v0 + 1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PATTERN.ack Write the playbook goes to the next step and saves the flag as acted", async ({ page }) => {
    const clean = await open(page, "/meetings?filter=pipeline", { patternDeals: 5 });
    const flag = page.getByRole("region", { name: /stage pattern|same stages/i });
    await expect(flag).toContainText(/write the playbook/i);
    await flag.locator("[data-contract='PATTERN.ack']").filter({ hasText: /write the playbook/i }).click(); // @ctl:PATTERN.ack
    await expect(page.getByRole("heading", { name: /playbook/i }).first()).toBeVisible(); // the next step
    await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from stage_pattern_flags"))[0]?.status).toBe("acted");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("PATTERN.ack Dismiss closes the flag and saves it as dismissed", async ({ page }) => {
    const clean = await open(page, "/meetings?filter=pipeline", { patternDeals: 5 });
    const again = page.getByRole("region", { name: /stage pattern|same stages/i });
    await again.locator("[data-contract='PATTERN.ack']").filter({ hasText: /dismiss/i }).click();
    await expect(again).toBeHidden();
    await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from stage_pattern_flags"))[0]?.status).toBe("dismissed");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
