import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, type E2EConfig } from "./_support";

// BP-05a tests-first (tests-ahead draft): step 0 screens (setup step 4) for each stage, the CSV
// import preview and confirm, the shared-facts confirm, the criterion override (gallery fixture
// until BP-06) and the dedupe agent question. Every control test checks the screen AND the
// database (BR-2). Controls: STEP0.preseed.save, STEP0.seed.add, STEP0.import.csv,
// STEP0.import.confirm, STEP0.pattern.confirm, CRIT.override, DEDUPE.answer.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-05a:
//   setup: "stage_done" + stage   BP-04a/BP-04b steps up to the sales cycle done; /setup opens step 0
//   seedAccount: true            one researched account (acme.example) with 10 criterion checks
//   seedDedupe: "company" | "person"   an open "Same company?" / "Same person?" question
// The agent-16 call answers from the recorded Anthropic fake (two shared facts).

type Stage = "pre_seed" | "seed" | "series_a_plus";
type Cfg = E2EConfig & { setup?: "stage_done"; stage?: Stage; seedAccount?: boolean; seedDedupe?: "company" | "person" };
const at = (stage: Stage): E2EConfig => ({ autoSignedIn: true, setup: "stage_done", stage } as Cfg as E2EConfig);
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);

function csv(lines: string[]): { name: string; mimeType: string; buffer: Buffer } {
  return { name: "customers.csv", mimeType: "text/csv", buffer: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(lines.join("\r\n") + "\r\n")]) };
}

test.describe("Step 0, pre-seed (BP-05a)", () => {
  test("@ctl:STEP0.preseed.save saves the hypothesis and its keep/kill rule", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.preseed.save; SCREENS_SPEC §2 step 4 pre-seed template
    const clean = await gotoApp(page, "/setup", at("pre_seed"));
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /your hypothesis|step 0/i })).toBeVisible();
    await expect(page.getByText(/We think .* struggles with .* because/)).toBeVisible(); // the example template
    await page.getByLabel(/customer type/i).fill("small accounting firms");
    await page.getByLabel(/^problem/i).fill("month-end reconciliation takes days");
    await page.getByLabel(/evidence/i).fill("job posts asking for reconciliation analysts");
    await page.getByLabel(/keep.*kill|keep it if/i).fill("Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.");
    const audit0 = await n(page, "select 1 from audit_log");
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:STEP0.preseed.save
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    expect(await n(page, "select 1 from step0_inputs where stage = 'pre_seed' and completed_at is not null")).toBe(1);
    expect(await n(page, "select 1 from segments where keep_kill_rule ilike '%2 of the first 80%'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.preseed.save a missing keep/kill rule is a field message; nothing saved", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.preseed.save "Missing keep/kill rule: field message"
    const clean = await gotoApp(page, "/setup", at("pre_seed"));
    await waitForStorage(page);
    await page.getByLabel(/customer type/i).fill("small accounting firms");
    await page.getByLabel(/^problem/i).fill("month-end reconciliation takes days");
    await page.getByLabel(/evidence/i).fill("job posts");
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:STEP0.preseed.save
    const field = page.getByLabel(/keep.*kill|keep it if/i);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    expect(await n(page, "select 1 from step0_inputs")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Step 0, seed and Series A+ (BP-05a)", () => {
  test("@ctl:STEP0.seed.add adds best and lost customers; a duplicate domain says 'Already added'", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.seed.add
    const clean = await gotoApp(page, "/setup", at("seed"));
    await waitForStorage(page);
    const audit0 = await n(page, "select 1 from audit_log");
    const best = page.getByRole("region", { name: /best customers/i });
    const lost = page.getByRole("region", { name: /lost/i });
    for (const d of ["a.example", "b.example", "c.example"]) {
      await best.getByLabel(/name or domain/i).fill(d);
      await best.getByRole("button", { name: /^add$/i }).click(); // @ctl:STEP0.seed.add
      await expect(best.getByRole("listitem").filter({ hasText: d })).toBeVisible();
    }
    await lost.getByLabel(/name or domain/i).fill("x.example");
    await lost.getByRole("button", { name: /^add$/i }).click(); // @ctl:STEP0.seed.add
    await expect(lost.getByRole("listitem").filter({ hasText: "x.example" })).toBeVisible();
    await best.getByLabel(/name or domain/i).fill("https://www.A.example/");
    await best.getByRole("button", { name: /^add$/i }).click(); // @ctl:STEP0.seed.add
    await expect(best.getByText("Already added")).toBeVisible();
    await expect(best.getByRole("listitem")).toHaveCount(3);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThanOrEqual(audit0 + 4);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.import.csv shows a preview with accepted and rejected rows and saves nothing", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.import.csv
    const clean = await gotoApp(page, "/setup", at("seed"));
    await waitForStorage(page);
    const before = (await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'"))[0].v;
    await page.getByLabel(/import csv/i).setInputFiles(csv(["name;domain", "Acme;acme.example", "=1+1;formula.example", "No Domain;"])); // @ctl:STEP0.import.csv
    const preview = page.getByRole("region", { name: /preview/i });
    await expect(preview).toContainText(/2 rows (ready|accepted)/i);
    await expect(preview).toContainText(/1 rows? (rejected|skipped)/i);
    await expect(preview.getByText(/line 4/i)).toBeVisible();
    await expect(preview.getByText("=1+1")).toBeVisible(); // shown as text, never evaluated
    expect((await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'"))[0].v).toBe(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.import.csv a 50,000-row file is parsed off the main thread (no long task over 200 ms)", async ({ page, browserName }) => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-32 "the main thread has no task over 200 ms"; UI-68 "Parse in a web worker"
    const clean = await gotoApp(page, "/setup", at("seed"));
    await waitForStorage(page);
    const lines = ["name,domain"];
    for (let i = 1; i <= 50_000; i++) lines.push(`Company ${i},c${i}.example`);
    if (browserName === "chromium") {
      await page.evaluate(() => {
        (window as unknown as { __long: number[] }).__long = [];
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) (window as unknown as { __long: number[] }).__long.push(e.duration);
        }).observe({ type: "longtask", buffered: false });
      });
    }
    await page.getByLabel(/import csv/i).setInputFiles(csv(lines)); // @ctl:STEP0.import.csv
    await expect(page.getByRole("region", { name: /preview/i })).toContainText(/50,000|50000/, { timeout: 60_000 });
    if (browserName === "chromium") {
      const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
      // D205: the real 200 ms budget locally; a shared CI runner gets x1.5 (issue 106 saw 231 ms).
      expect(Math.max(0, ...long)).toBeLessThanOrEqual(process.env.CI ? 300 : 200);
    }
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.import.confirm saves the rows, shows counts and starts the shared-facts agent; Cancel saves nothing", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.import.confirm
    const clean = await gotoApp(page, "/setup", at("series_a_plus"));
    await waitForStorage(page);
    await page.getByLabel(/import csv/i).setInputFiles(csv(["name,domain", "W1,w1.example", "W2,w2.example"])); // @ctl:STEP0.import.csv
    await page.getByRole("button", { name: /^cancel$/i }).click(); // @ctl:STEP0.import.confirm
    expect(await n(page, "select 1 from step0_inputs")).toBe(0);
    await page.getByLabel(/import csv/i).setInputFiles(csv(["name,domain", "W1,w1.example", "W2,w2.example", "W3,w3.example"])); // @ctl:STEP0.import.csv
    const audit0 = await n(page, "select 1 from audit_log");
    await page.getByRole("button", { name: /confirm import/i }).click(); // @ctl:STEP0.import.confirm
    await expect(page.getByText(/3 (closed-won )?deals? (imported|added)/i)).toBeVisible();
    await expect(page.getByText(/finding (the )?shared facts|looking for the pattern/i)).toBeVisible();
    expect(await n(page, "select 1 from step0_inputs where stage = 'series_a_plus'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.pattern.confirm confirming facts finishes step 0 and bumps the config version; 'Not true' removes one", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.pattern.confirm
    const clean = await gotoApp(page, "/setup", at("series_a_plus"));
    await waitForStorage(page);
    await page.getByLabel(/import csv/i).setInputFiles(csv(["name,domain", "W1,w1.example", "W2,w2.example", "W3,w3.example"])); // @ctl:STEP0.import.csv
    await page.getByRole("button", { name: /confirm import/i }).click(); // @ctl:STEP0.import.confirm
    const facts = page.getByRole("list", { name: /shared facts|pattern/i });
    await expect(facts.getByRole("listitem")).toHaveCount(2, { timeout: 15_000 });
    const v0 = Number((await dbQuery<{ v: number }>(page, "select max(version)::int as v from agent_configs where stage = 'series_a_plus'"))[0].v);
    await facts.getByRole("listitem").nth(1).getByRole("button", { name: /not true/i }).click(); // @ctl:STEP0.pattern.confirm
    await expect(facts.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: /^confirm$|looks right/i }).click(); // @ctl:STEP0.pattern.confirm
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    expect(Number((await dbQuery<{ v: number }>(page, "select max(version)::int as v from agent_configs where stage = 'series_a_plus'"))[0].v)).toBe(v0 + 1);
    expect(await n(page, "select 1 from step0_inputs where stage = 'series_a_plus' and completed_at is not null")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:STEP0.pattern.confirm editing a fact saves the edited words; an empty edit is refused", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md Confirm or edit each shared fact
    const clean = await gotoApp(page, "/setup", at("series_a_plus"));
    await waitForStorage(page);
    await page.getByLabel(/import csv/i).setInputFiles(csv(["name,domain", "W1,w1.example", "W2,w2.example", "W3,w3.example"])); // @ctl:STEP0.import.csv
    await page.getByRole("button", { name: /confirm import/i }).click(); // @ctl:STEP0.import.confirm
    const facts = page.getByRole("list", { name: /shared facts|pattern/i });
    await expect(facts.getByRole("listitem")).toHaveCount(2, { timeout: 15_000 });
    await facts.getByRole("listitem").first().getByRole("button", { name: /^edit$/i }).click(); // @ctl:STEP0.pattern.confirm
    const box = page.getByRole("textbox", { name: /edit fact/i });
    await box.fill("   ");
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:STEP0.pattern.confirm
    await expect(page.getByText(/write the fact/i)).toBeVisible();
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await box.fill("Buyers are heads of RevOps at 50-200 person SaaS companies");
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:STEP0.pattern.confirm
    await expect(facts).toContainText("Buyers are heads of RevOps at 50-200 person SaaS companies");
    await page.getByRole("button", { name: /looks right/i }).click(); // @ctl:STEP0.pattern.confirm
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    const saved = await dbQuery<{ f: string }>(page, "select jsonb_array_elements_text(payload->'facts') as f from step0_inputs where stage = 'series_a_plus'");
    expect(saved.map((r) => r.f)).toContain("Buyers are heads of RevOps at 50-200 person SaaS companies");
    expect(saved).toHaveLength(2);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("step 0 screens pass axe and reflow at 320 px", async ({ page }) => {
    // @spec: prompts/BP-05a design_checks
    await page.setViewportSize({ width: 320, height: 800 });
    for (const stage of ["pre_seed", "seed"] as const) {
      const clean = await gotoApp(page, "/setup", at(stage));
      await waitForStorage(page);
      // The page's own load must be clean before axe runs (D193, D367).
      expect(clean.errors, clean.errors.join("\n")).toEqual([]);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      // axe XHR-fetches the Google Fonts sheet tokens.css @imports, which trips connect-src:
      // that request is the test tool's, not the app's, so only that one report is ignored.
      const appErrors = withoutAxeFontFetch(clean.errors);
      expect(appErrors, appErrors.join("\n")).toEqual([]);
    }
  });
});

test.describe("Criterion override and dedupe questions (BP-05a)", () => {
  test("@ctl:CRIT.override sets a state with a note and shows 'Overridden by'; an empty note is refused", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md CRIT.override (gallery fixture until BP-06)
    const clean = await gotoApp(page, "/gallery", { autoSignedIn: true, setup: "stage_done", stage: "seed", seedAccount: true } as Cfg as E2EConfig);
    await waitForStorage(page);
    const crit = page.getByRole("listitem").filter({ hasText: /criterion 3|^3\b/i }).first();
    await crit.getByRole("button", { name: /override/i }).click(); // @ctl:CRIT.override
    await page.getByRole("radio", { name: /not met/i }).check();
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:CRIT.override
    await expect(page.getByLabel(/note/i)).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel(/note/i).fill("They moved off that stack last month.");
    await page.getByRole("button", { name: /^save$/i }).click(); // @ctl:CRIT.override
    await expect(crit).toContainText(/Overridden by/i);
    const row = await dbQuery<{ state: string; note: string }>(
      page,
      "select k.state, k.override_note as note from criterion_checks k join icp_criteria c on c.id = k.criterion_id where c.position = 3",
    );
    expect(row[0]).toEqual({ state: "not_met", note: "They moved off that stack last month." });
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:DEDUPE.answer 'No' to 'Same company?' keeps both accounts and closes the question", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md DEDUPE.answer
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, setup: "stage_done", stage: "seed", seedDedupe: "company" } as Cfg as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByText(/same company/i)).toBeVisible();
    const audit0 = await n(page, "select 1 from audit_log");
    await page.getByRole("button", { name: /^no/i }).click(); // @ctl:DEDUPE.answer
    await expect(page.getByText(/same company/i)).toHaveCount(0);
    expect(await n(page, "select 1 from accounts")).toBe(2);
    expect(await n(page, "select 1 from agent_questions where status = 'answered'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:DEDUPE.answer 'Yes' to 'Same person?' merges the two people", async ({ page }) => {
    // @spec: prompts/BP-05a-research-engine.md DEDUPE.answer "Merge or keep apart; audit row"
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, setup: "stage_done", stage: "seed", seedDedupe: "person" } as Cfg as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByText(/same person/i)).toBeVisible();
    expect(await n(page, "select 1 from people")).toBe(2);
    await page.getByRole("button", { name: /^yes/i }).click(); // @ctl:DEDUPE.answer
    await expect(page.getByText(/same person/i)).toHaveCount(0);
    expect(await n(page, "select 1 from people")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
