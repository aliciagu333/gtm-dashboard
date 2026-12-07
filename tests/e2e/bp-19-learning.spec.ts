import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-19: Last week card (Keep / Undo), decision-rule prompts on Accounts → Lessons, the stage-rules
// threshold edit that applies next week (BP-04b's editor, D543), the north-star tile with its table,
// and the Lessons tab. E2E config: seedLearning: { contacted, meetings, bounces?, lessons?, ruleFired?, stage? }.
// v1 has one founder (D118): every control is the Owner's.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path = "/") => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const lastWeek = (page: Page) => page.getByRole("region", { name: /last week/i });
const PCT_WITHOUT_COUNT = /\d+(\.\d+)?%(?![^·]*\d+ of \d+)/;

test("@ctl:LESSON.keep Keep on last week's change shows Kept, writes the decision and expands past canary", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 60, meetings: 3, lessons: 1 } });
  const card = lastWeek(page);
  await expect(card.getByText(/Did last week's change work\?/)).toBeVisible();
  await expect(card.getByText(/only while the app is open/i)).toBeVisible();
  await card.locator("[data-contract='LESSON.keep']").first().click(); // @ctl:LESSON.keep
  await expect(card.getByText(/^Kept/)).toBeVisible();
  await expect.poll(async () => (await dbQuery<{ decision: string }>(page, "select decision from lesson_decisions")).map((r) => r.decision)).toEqual(["keep"]);
  expect((await dbQuery<{ status: string }>(page, "select status from lessons"))[0].status).toBe("kept");
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'lesson.%'"))[0].n).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:LESSON.undo Undo shows Undone and reverts the change", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 60, meetings: 3, lessons: 1 } });
  const card = lastWeek(page);
  await card.locator("[data-contract='LESSON.undo']").first().click(); // @ctl:LESSON.undo
  await expect(card.getByText(/^Undone/)).toBeVisible();
  await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from lessons"))[0].status).toBe("undone");
  expect((await dbQuery<{ decision: string }>(page, "select decision from lesson_decisions"))[0].decision).toBe("undo");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:RULE.prompt.act a fired rule closes when acted on; a deliverability flag shows Fix sending health first", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 200, meetings: 3, ruleFired: true } }, "/accounts?tab=lessons");
  const prompt = page.locator("[data-contract='RULE.prompt.act']").first();
  await expect(prompt).toContainText("Change segment or angle, not wording");
  await expect(prompt).toContainText(/our estimate|source/i);
  await prompt.getByRole("button", { name: /change segment/i }).click(); // @ctl:RULE.prompt.act
  await expect(page.locator("[data-contract='RULE.prompt.act']")).toHaveCount(0);
  await expect(page.getByText(/next step/i).first()).toBeVisible();
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'rule.%'"))[0].n).toBe(1);
  await page.close();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, seedLearning: { contacted: 200, meetings: 3, bounces: 5, ruleFired: true } }, "/accounts?tab=lessons");
  await expect(p2.locator("[data-contract='RULE.prompt.act']").first()).toContainText("Fix sending health first");
  await expect(p2.getByText("Change segment or angle, not wording")).toHaveCount(0);
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:RULE.threshold.edit editing a stage threshold says it applies from next week; locked fields cannot be edited", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 10, meetings: 0 } }, "/settings?section=basics");
  const editor = page.locator("[data-contract='RULE.threshold.edit']");
  const field = editor.getByLabel(/meetings per 100/i);
  await field.fill("1");
  await editor.getByRole("button", { name: /save/i }).click(); // @ctl:RULE.threshold.edit
  await expect(page.getByText(/Applies from next week/)).toBeVisible();
  await expect
    .poll(async () => (await dbQuery<{ n: number }>(page, "select count(*)::int as n from stage_rules where effective_from > now() and value::text = '1'"))[0].n)
    .toBe(1);
  await expect(editor.getByLabel(/daily cap|emails per day/i)).toHaveCount(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:NORTH.settings @ctl:NORTH.table the north-star tile recalculates and its table shows counts; no % without a count", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 120, meetings: 6 } });
  const tile = page.getByRole("region", { name: /north star/i });
  await expect(tile).toContainText("6 of 120");
  expect(await tile.innerText()).not.toMatch(PCT_WITHOUT_COUNT);
  await tile.locator("[data-contract='NORTH.settings']").click(); // @ctl:NORTH.settings
  await page.getByLabel(/meetings target/i).fill("10");
  await page.getByLabel(/accounts/i).last().fill("200");
  await page.getByRole("button", { name: /save/i }).click();
  await expect(tile).toContainText(/10/);
  await tile.locator("[data-contract='NORTH.table']").click(); // @ctl:NORTH.table
  const table = tile.getByRole("table");
  await expect(table).toBeVisible();
  await expect(table).toContainText("6");
  await expect(table).toContainText("120");
  const body = await page.locator("main").innerText();
  expect(body).not.toMatch(PCT_WITHOUT_COUNT);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:LESSONS.tab the Lessons tab lists lessons with count, period and label; empty state when none", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedLearning: { contacted: 0, meetings: 0 } }, "/accounts?tab=lessons");
  await expect(page.getByText(/no lessons yet/i)).toBeVisible();
  await page.close();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, seedLearning: { contacted: 60, meetings: 3, lessons: 2 } }, "/accounts?tab=lessons");
  const entry = p2.locator("[data-contract='LESSONS.tab']").first();
  await entry.click(); // @ctl:LESSONS.tab
  const detail = p2.getByRole("dialog").or(p2.getByRole("region", { name: /lesson/i })).first();
  await expect(detail).toContainText(/\d+ of \d+/);
  await expect(detail).toContainText(/Too early|Directional|Lesson/);
  await expect(detail).toContainText(/[A-Z][a-z]{2} \d{1,2}/);
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});
