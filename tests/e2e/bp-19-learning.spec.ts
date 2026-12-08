import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-19 tests-first (Tier 1 controls): LESSON.keep, LESSON.undo (Today → Last week card) and
// RULE.prompt.act (Accounts → decision-rule prompt). Each checks the screen AND the database.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-19 on top
// of BP-05b's "complete" setup:
//   learning: "last_week"    seed; one change running at canary 20% (bucket first_email_length,
//                            "Shorter first emails", 3 meetings from 60 accounts vs 1 from 58,
//                            Directional) and 2 proposed lessons; the Last week card shows
//                            whatever the weekday
//             "rule_prompt"  seed; 200 first-touched accounts and 3 held meetings, deliverability
//                            clean: the weekly rule "Change segment or angle, not wording" fires
type Cfg = E2EConfig & { setup?: "complete"; stage?: "seed"; learning?: "last_week" | "rule_prompt" };
const at = (learning: "last_week" | "rule_prompt"): E2EConfig =>
  ({ autoSignedIn: true, setup: "complete", stage: "seed", learning }) as Cfg as E2EConfig;

const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const lessonStatus = async (page: Page, bucket: string) =>
  (await dbQuery<{ status: string }>(page, "select status from lessons where bucket = $1 order by created_at desc limit 1", [bucket]))[0]?.status;

async function openToday(page: Page, cfg: E2EConfig): Promise<string[]> {
  const clean = await gotoApp(page, "/", cfg);
  await waitForStorage(page);
  await expect(page.getByRole("region", { name: /last week/i })).toBeVisible();
  return clean.errors;
}

test.describe("Today: Last week card (BP-19)", () => {
  test("@ctl:LESSON.keep Keep applies last week's change beyond the canary: card updates, lessons row kept, audit row", async ({ page }) => {
    // @spec: prompts/BP-19-learning-loop.md LESSON.keep; AT3 "A proposed change waits for the Owner's Keep"; LEARNING §4 "Keep applies the change beyond the canary"
    const errors = await openToday(page, at("last_week"));
    const card = page.getByRole("region", { name: /last week/i });
    await expect(card.getByText(/did last week's change work/i)).toBeVisible();
    await expect(card.getByText(/3 meetings from 60 accounts/i)).toBeVisible();
    await expect(card.getByText(/directional/i).first()).toBeVisible();
    expect(await lessonStatus(page, "first_email_length")).toBe("canary");
    const audit0 = await n(page, "select 1 from audit_log where action = 'lesson.keep'");
    await card.getByRole("button", { name: /^keep$/i }).first().click(); // @ctl:LESSON.keep
    await expect(card.getByText(/kept/i).first()).toBeVisible();
    expect(await lessonStatus(page, "first_email_length")).toBe("kept");
    expect(await n(page, "select 1 from audit_log where action = 'lesson.keep'")).toBe(audit0 + 1);
    expect(await n(page, "select 1 from lesson_decisions where decision = 'keep'")).toBeGreaterThanOrEqual(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LESSON.undo Undo reverts last week's change: card says undone, canary stopped, audit row", async ({ page }) => {
    // @spec: prompts/BP-19-learning-loop.md LESSON.undo; LEARNING §4 "Undo reverts to the last known-good version within one cycle"
    const errors = await openToday(page, at("last_week"));
    const card = page.getByRole("region", { name: /last week/i });
    const audit0 = await n(page, "select 1 from audit_log where action = 'lesson.undo'");
    await card.getByRole("button", { name: /^undo$/i }).first().click(); // @ctl:LESSON.undo
    await expect(card.getByText(/undone/i).first()).toBeVisible();
    expect(await lessonStatus(page, "first_email_length")).toBe("undone");
    expect(await n(page, "select 1 from learning_canaries where bucket = 'first_email_length' and status = 'running'")).toBe(0);
    expect(await n(page, "select 1 from audit_log where action = 'lesson.undo'")).toBe(audit0 + 1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("every rate on the card shows its count; nothing claims a send was approved", async ({ page }) => {
    // @spec: prompts/BP-19-learning-loop.md "Every rate shows its count and denominator"; LEARNING §4 "Accepting the plan never approves a send"
    const errors = await openToday(page, at("last_week"));
    const card = page.getByRole("region", { name: /last week/i });
    const text = await card.innerText();
    expect(text).not.toMatch(/\d\s*%(?![^(]*\d+ of \d+)/); // a % only next to its "N of M"
    await expect(card.getByRole("link", { name: /this week's plan|today/i })).toBeVisible();
    expect(await n(page, "select 1 from audit_log where action like 'approv%'")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts: decision-rule prompt (BP-19)", () => {
  test("@ctl:RULE.prompt.act the seed rule fires with its source; acting records the founder's choice and applies nothing by itself", async ({ page }) => {
    // @spec: prompts/BP-19-learning-loop.md AT10 "Change segment or angle, not wording fires, labelled with its source, after deliverability is checked"; LEARNING §5 "none applies itself"
    const clean = await gotoApp(page, "/accounts", at("rule_prompt"));
    await waitForStorage(page);
    const prompt = page.getByRole("region", { name: /suggestion|decision rule/i });
    await expect(prompt.getByText(/change segment or angle, not wording/i)).toBeVisible();
    await expect(prompt.getByText(/our estimate|source/i).first()).toBeVisible();
    const sends0 = await n(page, "select 1 from sends");
    const audit0 = await n(page, "select 1 from audit_log where action = 'rule.prompt.act'");
    await prompt.getByRole("button", { name: /change segment|change angle|got it/i }).first().click(); // @ctl:RULE.prompt.act
    await expect(prompt.getByText(/noted|done|you chose/i).first()).toBeVisible();
    expect(await n(page, "select 1 from lesson_decisions where decision = 'act'")).toBe(1);
    expect(await n(page, "select 1 from audit_log where action = 'rule.prompt.act'")).toBe(audit0 + 1);
    expect(await n(page, "select 1 from sends")).toBe(sends0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
