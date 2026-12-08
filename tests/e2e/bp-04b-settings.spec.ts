import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, type E2EConfig } from "./_support";

// BP-04b tests-first (tests-ahead draft): Settings -> Basics: stage switch with preview,
// default editors with locked items, plain-language switch. Every control test checks the
// screen AND the database (BR-2). Controls: SETTINGS.stage.switch, SETTINGS.stage.cancel,
// SETTINGS.defaults.save, SETTINGS.plain.toggle.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-04b:
//   setup: "complete"   setup steps 2–5 done through the real actions, with
//   stage: <stage>      this traction answer (pre_seed / seed / series_a_plus), cycle "1_3m",
//                       20 minutes, goal 3; agent card already seen.

type Cfg = E2EConfig & { setup?: "complete"; stage?: "pre_seed" | "seed" | "series_a_plus" };
const onSeed: Cfg = { autoSignedIn: true, setup: "complete", stage: "seed" };

const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const snapshot = async (page: Page) =>
  JSON.stringify({
    cfg: await dbQuery(page, "select stage, version from agent_configs order by stage, version"),
    hist: await dbQuery(page, "select stage, ended_at is null as open from workspace_stage_history order by started_at"),
    stage: await dbQuery(page, "select current_stage from workspaces"),
    audit: await n(page, "select 1 from audit_log"),
  });

async function openBasics(page: Page, cfg: Cfg): Promise<string[]> {
  const clean = await gotoApp(page, "/settings", cfg as E2EConfig);
  await waitForStorage(page);
  await expect(page.getByRole("heading", { name: /^basics$/i })).toBeVisible();
  return clean.errors;
}

test.describe("Settings -> Basics -> Stage (BP-04b)", () => {
  test("@ctl:SETTINGS.stage.switch previews what changes, then switches: new chip, new config version, history row, audit row", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md SETTINGS.stage.switch; acceptance 2
    const errors = await openBasics(page, onSeed);
    await expect(page.getByText(/^seed$/i).first()).toBeVisible();
    const audit0 = await n(page, "select 1 from audit_log");
    await page.getByRole("button", { name: /change stage/i }).click(); // @ctl:SETTINGS.stage.switch
    await page.getByRole("radio", { name: /series a\+/i }).check();
    const preview = page.getByRole("region", { name: /what will change/i });
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("listitem").first()).toBeVisible();
    await expect(preview.getByText(/criteria|required|sequence|follow-up emails/i).first()).toBeVisible();
    expect(await n(page, "select 1 from agent_configs")).toBe(1); // preview writes nothing
    await page.getByRole("button", { name: /^switch$/i }).click(); // @ctl:SETTINGS.stage.switch
    await expect(page.getByText(/series a\+/i).first()).toBeVisible();
    await expect(page.getByRole("status")).toContainText(/switched|saved/i);

    expect((await dbQuery<{ s: string }>(page, "select current_stage as s from workspaces"))[0].s).toBe("series_a_plus");
    expect(await n(page, "select 1 from agent_configs where stage = 'series_a_plus'")).toBe(1);
    expect(await n(page, "select 1 from agent_configs where stage = 'seed' and version = 1")).toBe(1);
    expect(await n(page, "select 1 from workspace_stage_history")).toBe(2);
    expect(await n(page, "select 1 from workspace_stage_history where ended_at is null and stage = 'series_a_plus'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.stage.cancel closes the preview and changes nothing", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md SETTINGS.stage.cancel "No change"
    const errors = await openBasics(page, onSeed);
    const before = await snapshot(page);
    await page.getByRole("button", { name: /change stage/i }).click(); // @ctl:SETTINGS.stage.switch
    await page.getByRole("radio", { name: /pre-seed/i }).check();
    await expect(page.getByRole("region", { name: /what will change/i })).toBeVisible();
    await page.getByRole("button", { name: /^cancel$/i }).click(); // @ctl:SETTINGS.stage.cancel
    await expect(page.getByRole("region", { name: /what will change/i })).toHaveCount(0);
    await expect(page.getByText(/^seed$/i).first()).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Settings -> Basics -> default editors (BP-04b)", () => {
  test("@ctl:SETTINGS.defaults.save editing a criterion's window saves a new config version with Undo", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md SETTINGS.defaults.save "Saved state; Undo available | New config version; audit row"
    const errors = await openBasics(page, onSeed);
    const audit0 = await n(page, "select 1 from audit_log");
    const editor = page.getByRole("region", { name: /ideal customer criteria|criteria/i });
    await editor.getByLabel(/criterion 6 .*days|days .*criterion 6/i).fill("180");
    await editor.getByRole("button", { name: /^save$/i }).click(); // @ctl:SETTINGS.defaults.save
    await expect(page.getByRole("status")).toContainText(/saved/i);
    await expect(page.getByRole("button", { name: /^undo$/i })).toBeVisible();
    expect(await n(page, "select 1 from agent_configs where stage = 'seed'")).toBe(2);
    const v2 = await dbQuery<{ d: number }>(
      page,
      "select c.freshness_days as d from icp_criteria c join agent_configs a on a.rubric_id = c.rubric_id where a.stage = 'seed' and a.version = 2 and c.position = 6",
    );
    expect(Number(v2[0].d)).toBe(180);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.defaults.save each editor (criteria, required, windows, rules, sequence template) saves", async ({ page }) => {
    // @spec: prompts/BP-04b scope "Editors for rubric criteria, required flags, windows, stage rules ... and the sequence template; each save creates a new config version"
    const errors = await openBasics(page, onSeed);
    const criteria = page.getByRole("region", { name: /ideal customer criteria|criteria/i });
    await criteria.getByLabel(/criterion 2 .*wording|wording .*criterion 2/i).fill("Size within our best customers' band");
    await criteria.getByRole("checkbox", { name: /criterion 3 .*required|required .*criterion 3/i }).check();
    await criteria.getByRole("button", { name: /^save$/i }).click(); // @ctl:SETTINGS.defaults.save
    await expect(page.getByRole("status")).toContainText(/saved/i);
    const rules = page.getByRole("region", { name: /decision rules/i });
    await expect(rules.getByText(/our estimate/i).first()).toBeVisible();
    await rules.getByLabel(/held .*qualified/i).fill("35");
    await rules.getByRole("button", { name: /^save$/i }).click(); // @ctl:SETTINGS.defaults.save
    await expect(page.getByRole("status")).toContainText(/saved/i);
    const seq = page.getByRole("region", { name: /sequence|follow-up emails/i });
    await seq.getByLabel(/day/i).first().fill("2");
    await seq.getByRole("button", { name: /^save$/i }).click(); // @ctl:SETTINGS.defaults.save
    await expect(page.getByRole("status")).toContainText(/saved/i);
    expect(await n(page, "select 1 from agent_configs where stage = 'seed'")).toBeGreaterThanOrEqual(4);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.defaults.save locked rules are shown fixed with no input; slip thresholds are not in this editor", async ({ page }) => {
    // @spec: prompts/BP-04b SETTINGS.defaults.save "Locked rules: shown fixed, no input"; D168 (3)
    const errors = await openBasics(page, onSeed);
    const locked = page.getByRole("region", { name: /always on|fixed rules|locked/i });
    await expect(locked).toBeVisible();
    await expect(locked.getByText(/≤30\/day per mailbox|30 a day per mailbox/i)).toBeVisible();
    await expect(locked.getByText(/never a %|never a percentage/i)).toBeVisible();
    await expect(locked.getByRole("textbox")).toHaveCount(0);
    await expect(locked.getByRole("spinbutton")).toHaveCount(0);
    await expect(locked.getByRole("checkbox")).toHaveCount(0);
    // Not in this editor: BP-27 edits the slip thresholds only in its own Settings → Pipeline section (D168 (3), D609).
    const slip = /no dated next step|no meeting for|close date moved/i;
    await expect(page.getByRole("region", { name: /pipeline/i })).toBeVisible();
    const inPipeline = await page.getByRole("region", { name: /pipeline/i }).getByLabel(slip).count();
    await expect(page.getByLabel(slip)).toHaveCount(inPipeline);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.defaults.save an invalid window shows a field message and saves nothing", async ({ page }) => {
    // @spec: prompts/BP-04b SETTINGS.defaults.save "invalid value: field message"; UI-78
    const errors = await openBasics(page, onSeed);
    const editor = page.getByRole("region", { name: /ideal customer criteria|criteria/i });
    const field = editor.getByLabel(/criterion 6 .*days|days .*criterion 6/i);
    await field.fill("0");
    await editor.getByRole("button", { name: /^save$/i }).click(); // @ctl:SETTINGS.defaults.save
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(editor.getByText(/at least 1 day|more than 0/i)).toBeVisible();
    expect(await n(page, "select 1 from agent_configs")).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Settings -> Basics passes axe and reflows at 320 px", async ({ page }) => {
    // @spec: prompts/BP-04b design_checks
    await page.setViewportSize({ width: 320, height: 800 });
    const errors = await openBasics(page, onSeed);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const appErrors = withoutAxeFontFetch(errors); // D368
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });
});

test.describe("Plain-language mode (BP-04b, F-S9-09)", () => {
  test("@ctl:SETTINGS.plain.toggle 'No customers yet' starts in plain words; turning it off switches every screen back", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md acceptance 6 and SETTINGS.plain.toggle
    const clean = await gotoApp(page, "/", { autoSignedIn: true, setup: "complete", stage: "pre_seed" } as E2EConfig);
    await waitForStorage(page);
    const main = page.getByRole("main");
    await expect(main.getByText(/follow-up emails/i).first()).toBeVisible();
    await expect(main.getByText(/\bsequences?\b/i)).toHaveCount(0);

    await page.goto("/settings");
    await waitForStorage(page);
    const sw = page.getByRole("switch", { name: /plain language/i });
    await expect(sw).toBeChecked();
    await sw.click(); // @ctl:SETTINGS.plain.toggle
    await expect(page.getByRole("status")).toContainText("Saved");
    await expect(sw).not.toBeChecked();
    // The words switch at once on this screen too (the sequence editor's heading).
    await expect(page.getByRole("region", { name: /\bsequence\b/i })).toBeVisible();
    expect((await dbQuery<{ p: boolean }>(page, "select plain_language as p from user_settings"))[0].p).toBe(false);

    await page.goto("/");
    await waitForStorage(page);
    await expect(page.getByRole("main").getByText(/\bsequence\b/i).first()).toBeVisible();
    await expect(page.getByRole("main").getByText(/follow-up emails/i)).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.plain.toggle a seed product founder starts without plain words and can turn them on", async ({ page }) => {
    // @spec: docs/DECISIONS.md D111; prompts/BP-04b SETTINGS.plain.toggle "Preference saved per user; audit row"
    const errors = await openBasics(page, onSeed);
    const sw = page.getByRole("switch", { name: /plain language/i });
    await expect(sw).not.toBeChecked();
    const audit0 = await n(page, "select 1 from audit_log");
    await sw.click(); // @ctl:SETTINGS.plain.toggle
    await expect(page.getByRole("status")).toContainText("Saved");
    expect((await dbQuery<{ p: boolean }>(page, "select plain_language as p from user_settings"))[0].p).toBe(true);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
