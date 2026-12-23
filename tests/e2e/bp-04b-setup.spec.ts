import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, scanAxe, type E2EConfig } from "./_support";

// BP-04b tests-first (tests-ahead draft): setup step 3 "Where you are", the sales-cycle
// question and step 5 "Time and pace". Every control test checks the screen AND the database
// (BR-2). Controls: SETUP.stage.pick, SETUP.cycle.pick, SETUP.pace.save.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-04b:
//   setup: "company_done"  BP-04a's steps are done (data notice acknowledged, a confirmed
//                          product profile with offering_kind "product"), so /setup resumes at step 3
//   offering: "services"   the confirmed profile's offering kind
// dbQuery comes from BP-03d / BP-03e (the e2e read-only query hook).

type Cfg = E2EConfig & { setup?: "company_done"; offering?: "product" | "services" };
const atStep3: Cfg = { autoSignedIn: true, setup: "company_done" };

const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);

async function pickStage(page: Page, choice: RegExp): Promise<void> {
  await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
  await page.getByRole("radio", { name: choice }).check(); // @ctl:SETUP.stage.pick
  await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.stage.pick
}

// D365: BP-05a's step 0 (SCREENS_SPEC §2 step 4) now sits between the sales cycle and step 5, so
// the paths below finish it the way a founder does before they reach "Time and pace".
async function finishStep0(page: Page): Promise<void> {
  const heading = page.getByRole("heading", { name: /^step 0/i });
  await expect(heading).toBeVisible();
  const name = (await heading.textContent()) ?? "";
  if (name.toLowerCase().includes("hypothesis")) {
    await page.getByLabel(/customer type/i).fill("small accounting firms");
    await page.getByLabel(/^problem/i).fill("month-end reconciliation takes days");
    await page.getByLabel(/evidence/i).fill("job posts asking for reconciliation analysts");
    await page.getByLabel(/keep.*kill|keep it if/i).fill("Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.");
    await page.getByRole("button", { name: /^save$/i }).click();
    return;
  }
  const lists: [RegExp, string][] = name.toLowerCase().includes("closed-won")
    ? [[/closed-won/i, "w"]]
    : [[/best customers/i, "b"], [/lost/i, "l"]];
  for (const [region, prefix] of lists) {
    const r = page.getByRole("region", { name: region });
    for (const i of [1, 2, 3]) {
      await r.getByLabel(/name or domain/i).fill(`${prefix}${i}.example`);
      await r.getByRole("button", { name: /^add$/i }).click();
      await expect(r.getByRole("listitem").filter({ hasText: `${prefix}${i}.example` })).toBeVisible();
    }
  }
  await expect(page.getByRole("list", { name: /shared facts|pattern/i }).getByRole("listitem").first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /^confirm$|looks right/i }).click();
}

test.describe("Setup step 3, sales cycle, step 5 (BP-04b)", () => {
  test("@ctl:SETUP.stage.pick shows three traction answers with stage descriptions and seeds the chosen stage", async ({ page }) => {
    // @spec: docs/design/SCREENS_SPEC.md §2 step 3; docs/design/STAGE_PLAYBOOKS.md §1 picker descriptions
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
    await expect(page.getByRole("radio", { name: /no customers yet/i })).toBeVisible();
    await expect(page.getByRole("radio", { name: /1–30 paying customers/i })).toBeVisible();
    await expect(page.getByRole("radio", { name: /repeatable sales, a team or a series a/i })).toBeVisible();
    await expect(page.getByText("Before product-market fit. Still learning which problem and buyer are real.")).toBeVisible();
    await expect(page.getByText("First 5–30 customers. Finding the pattern that repeats.")).toBeVisible();
    await expect(page.getByText("Proven motion. Scaling pipeline from a defined segment.")).toBeVisible();
    await expect(page.getByText("This sets your starting playbook. Change it any time.")).toBeVisible();
    const audit0 = await n(page, "select 1 from audit_log");

    await pickStage(page, /1–30 paying customers/i);
    await expect(page.getByRole("heading", { name: /sales cycle|how long .* to close/i })).toBeVisible();

    expect((await dbQuery<{ s: string }>(page, "select current_stage as s from workspaces"))[0].s).toBe("seed");
    expect(await n(page, "select 1 from workspace_stage_history where stage = 'seed' and ended_at is null")).toBe(1);
    expect(await n(page, "select 1 from agent_configs where stage = 'seed' and version = 1")).toBe(1);
    expect(await n(page, "select 1 from icp_criteria")).toBe(10);
    expect(await n(page, "select 1 from stage_rules where stage = 'seed'")).toBeGreaterThan(0);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.stage.pick Continue with no answer picked shows a field message and saves nothing", async ({ page }) => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-78 (form errors linked and focused)
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.stage.pick
    await expect(page.getByText(/pick the one closest to you|choose one/i)).toBeVisible();
    expect(await n(page, "select 1 from workspace_stage_history")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.cycle.pick saves the sales cycle and its slip defaults, then shows step 5", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md SETUP.cycle.pick and the sales-cycle table (D168)
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await pickStage(page, /1–30 paying customers/i);
    for (const label of [/under 1 month/i, /1–3 months/i, /3–6 months/i, /6\+ months/i]) {
      await expect(page.getByRole("radio", { name: label })).toBeVisible();
    }
    await page.getByRole("radio", { name: /3–6 months/i }).check(); // @ctl:SETUP.cycle.pick
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.cycle.pick
    await finishStep0(page); // D365: step 0 comes before step 5
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();

    expect((await dbQuery<{ c: string }>(page, "select sales_cycle as c from workspaces"))[0].c).toBe("3_6m");
    const rules = await dbQuery<{ key: string; value: string; j: boolean }>(
      page,
      "select key, value::text as value, is_judgment as j from stage_rules where key like 'slip_%' order by key",
    );
    const byKey = Object.fromEntries(rules.map((r) => [r.key, Number(r.value)]));
    expect(byKey).toMatchObject({ slip_no_next_step_days: 7, slip_no_meeting_days: 14, slip_close_date_moves: 2 });
    expect(rules.every((r) => r.j)).toBe(true);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.pace.save saves minutes and the weekly goal (default 3) and goes on to step 8, How will you send", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md SETUP.pace.save; SCREENS_SPEC §2 step 5
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await pickStage(page, /1–30 paying customers/i);
    await page.getByRole("radio", { name: /1–3 months/i }).check(); // @ctl:SETUP.cycle.pick
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.cycle.pick
    await finishStep0(page); // D365: step 0 comes before step 5
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    await expect(page.getByText("Starts at 10 a day and grows to at most 30")).toBeVisible();
    for (const m of ["10", "20", "30"]) await expect(page.getByRole("radio", { name: new RegExp(`^${m} minutes`, "i") })).toBeVisible();
    await expect(page.getByLabel(/meetings per week/i)).toHaveValue("3"); // seed: meetings per week
    await page.getByRole("radio", { name: /^20 minutes/i }).check(); // @ctl:SETUP.pace.save
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.pace.save

    // D264: setup goes on to steps 8-11 (SCREENS_SPEC §2); Today still lists what blocks sending.
    await expect(page.getByRole("heading", { name: /how will you send/i })).toBeVisible();
    await page.goto("/");
    await waitForStorage(page);
    await expect(page.getByText("Nothing can send yet")).toBeVisible();
    expect(Number((await dbQuery<{ t: number }>(page, "select time_budget_min as t from memberships where role = 'owner'"))[0].t)).toBe(20);
    expect(Number((await dbQuery<{ g: number }>(page, "select weekly_goal as g from workspaces"))[0].g)).toBe(3);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.pace.save at pre-seed the goal is commitments per month", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md step 5 "weekly goal (meetings per week, or commitments per month at pre-seed)"
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await pickStage(page, /no customers yet/i);
    await page.getByRole("radio", { name: /under 1 month/i }).check(); // @ctl:SETUP.cycle.pick
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.cycle.pick
    await finishStep0(page); // D365: step 0 comes before step 5
    await expect(page.getByLabel(/commitments per month/i)).toBeVisible();
    await page.getByLabel(/commitments per month/i).selectOption("5");
    await page.getByRole("radio", { name: /^10 minutes/i }).check(); // @ctl:SETUP.pace.save
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.pace.save
    // D264: setup goes on to steps 8-11 (SCREENS_SPEC §2); Today still lists what blocks sending.
    await expect(page.getByRole("heading", { name: /how will you send/i })).toBeVisible();
    await page.goto("/");
    await waitForStorage(page);
    await expect(page.getByText("Nothing can send yet")).toBeVisible();
    expect(Number((await dbQuery<{ g: number }>(page, "select weekly_goal as g from workspaces"))[0].g)).toBe(5);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a founder who leaves at step 5 comes back to step 5, with earlier answers kept", async ({ page }) => {
    // @spec: prompts/BP-04b "a founder who never finishes step 5"; BP-04a "Setup resumes at the last unfinished step"
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await pickStage(page, /repeatable sales/i);
    await page.getByRole("radio", { name: /6\+ months/i }).check(); // @ctl:SETUP.cycle.pick
    await page.getByRole("button", { name: /^continue$/i }).click(); // @ctl:SETUP.cycle.pick
    await finishStep0(page); // D365: step 0 comes before step 5
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    await page.goto("/");
    await waitForStorage(page); // D356: let Today finish loading before leaving (D166 rule)
    await page.goto("/setup");
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    expect(await n(page, "select 1 from workspace_stage_history")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("steps 3 and 5 pass axe, work by keyboard and reflow at 320 px", async ({ page, browserName }) => {
    // @spec: prompts/BP-04b design_checks "axe shows 0 violations; keyboard path works; 320 px reflow works"
    await page.setViewportSize({ width: 320, height: 800 });
    const clean = await gotoApp(page, "/setup", atStep3 as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
    expect((await scanAxe(page, browserName)).violations /* D664: Firefox scans a static copy */).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Keyboard only: focus the first answer, choose it, then Continue.
    await page.getByRole("radio", { name: /no customers yet/i }).focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: /^continue$/i }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /sales cycle|how long .* to close/i })).toBeVisible();
    await page.getByRole("radio", { name: /under 1 month/i }).focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: /^continue$/i }).focus();
    await page.keyboard.press("Enter");
    await finishStep0(page); // D365: step 0 comes before step 5
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    expect((await scanAxe(page, browserName)).violations /* D664: Firefox scans a static copy */).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const appErrors = withoutAxeFontFetch(clean.errors); // D368
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });

  test("KPI: sign-in to finished setup steps 2–5 takes under 5 minutes on the text path", async ({ page }) => {
    // @spec: prompts/BP-04b kpis "Time from sign-in to finished setup steps 2–5 ... ≤5 minutes"; BP-04a SETUP.company.text
    const t0 = performance.now();
    const clean = await gotoApp(page, "/setup", { autoSignedIn: true });
    await waitForStorage(page);
    const ack = page.getByRole("button", { name: /i understand/i });
    const writeIt = page.getByRole("button", { name: /write it instead/i });
    // D247: wait for setup's first step before checking for the notice (a slow WebKit run counted
    // 0 before it rendered, then waited forever for step 2).
    await expect(ack.or(writeIt).first()).toBeVisible({ timeout: 30_000 });
    if (await ack.count()) await ack.click();
    await writeIt.click();
    // D358: BP-04a's step 2 keeps "Your website" on screen beside the text path, so pick the text box by its label.
    await page.getByLabel("What you sell, in about 3 sentences").fill("We sell docs search to support teams. They answer customers faster. We charge per seat.");
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.getByRole("button", { name: /looks right/i }).click();
    await pickStage(page, /1–30 paying customers/i);
    await page.getByRole("radio", { name: /1–3 months/i }).check();
    await page.getByRole("button", { name: /^continue$/i }).click();
    await finishStep0(page); // D365: step 0 comes before step 5
    await page.getByRole("radio", { name: /^10 minutes/i }).check();
    await page.getByRole("button", { name: /^continue$/i }).click();
    // D264: setup goes on to steps 8-11 (SCREENS_SPEC §2); Today still lists what blocks sending.
    await expect(page.getByRole("heading", { name: /how will you send/i })).toBeVisible();
    await page.goto("/");
    await waitForStorage(page);
    await expect(page.getByText("Nothing can send yet")).toBeVisible();
    expect(performance.now() - t0).toBeLessThan(5 * 60_000);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
