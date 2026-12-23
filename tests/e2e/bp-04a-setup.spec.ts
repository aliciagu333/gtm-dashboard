import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, type E2EConfig } from "./_support";

// BP-04a: the setup wizard (step registry, resume, Back), the data-use notice, Settings -> Your
// data, and step 2 "Your company" (URL path through the setup profiler; text path). Every
// control test checks the screen AND the database (BR-2). Controls: SETUP.back,
// SETUP.notice.ack, SETUP.notice.yourdata, SETUP.company.url, SETUP.company.text,
// SETUP.company.confirm.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-04a:
//   noticeAcked: true       the data-use notice is already acknowledged (through the real action)
//   setup: "company_done"   BP-04a's steps are done: notice acknowledged and a confirmed product
//                           profile (offering kind from `offering`, default "product")
//   fakeStep3: true         a test-registered step 3 (D167) when no prompt has registered one
// The founder's website comes from the in-browser fake web (src/fakes/setup-web.ts): the CT-1
// research and QX contracts until BP-03b/BP-03c merge, with the Anthropic API faked.

type Cfg = E2EConfig & { noticeAcked?: boolean; setup?: "company_done"; offering?: "product" | "services"; fakeStep3?: boolean };
const fresh: Cfg = { autoSignedIn: true, fakeStep3: true };
const acked: Cfg = { ...fresh, noticeAcked: true };

const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const profile = async (page: Page) =>
  (await dbQuery<{ p: Record<string, unknown> | null }>(page, "select product_profile as p from workspaces limit 1"))[0].p;
const ackAt = async (page: Page) =>
  (await dbQuery<{ at: string | null }>(page, "select data_notice_ack_at::text as at from memberships where role = 'owner'"))[0].at;
const audits = (page: Page, action: string) => n(page, "select 1 from audit_log where action = $1", [action]);
const counter = async (page: Page) =>
  (await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'"))[0].v;
const fetches = (page: Page) => page.evaluate(() => [...((window as unknown as { __GTM_SETUP_FETCHES__?: string[] }).__GTM_SETUP_FETCHES__ ?? [])]);

const open = async (page: Page, cfg: Cfg, path = "/setup") => {
  const clean = await gotoApp(page, path, cfg as E2EConfig);
  await waitForStorage(page);
  return clean;
};

const noticeHeading = (page: Page) => page.getByRole("heading", { name: "How we use your data" });
const companyHeading = (page: Page) => page.getByRole("heading", { name: "Your company" });
const step3 = (page: Page) => page.getByText(/^Step 3 of \d+$/);
const THREE = "We sell Acme Docs, a search tool for help-center articles. Support teams at software companies buy it. They answer customer questions faster.";

async function writeIt(page: Page, text = THREE) {
  await page.getByRole("button", { name: "Write it instead" }).click(); // @ctl:SETUP.company.text
  await page.getByLabel("What you sell, in about 3 sentences").fill(text);
  await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
  await expect(page.getByRole("button", { name: "Looks right" })).toBeVisible();
}

async function finishStep2(page: Page) {
  await writeIt(page);
  await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
  await expect(step3(page)).toBeVisible();
}

test.describe("Setup: data-use notice (BP-04a)", () => {
  test("@ctl:SETUP.notice.ack a new workspace sees the notice first, with no Back; I understand unlocks step 2 and is stored", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given a new workspace When the first site fetch is about to run Then the data-use notice is shown first"
    const clean = await open(page, fresh);
    await expect(noticeHeading(page)).toBeVisible();
    await expect(page.getByText(/^Step 1 of \d+$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Read my site" })).toHaveCount(0);
    for (const t of [/never linkedin/i, /until you delete it/i, /Anthropic processes AI requests made with your own key/i, /Google holds your Gmail and your Drive backup/i, /receive nothing/i]) {
      await expect(page.getByText(t)).toBeVisible();
    }
    expect(await ackAt(page)).toBeNull();

    await page.getByRole("button", { name: "I understand" }).click(); // @ctl:SETUP.notice.ack
    await expect(companyHeading(page)).toBeVisible();
    await expect(page.getByText(/^Step 2 of \d+$/)).toBeVisible();
    expect(await ackAt(page)).not.toBeNull();
    expect(await audits(page, "setup.notice.ack")).toBe(1);
    expect(await fetches(page)).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.notice.ack nothing is fetched before the notice is acknowledged, even when step 2 is asked for directly", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Gate: no fetch of the founder's site before acknowledgement."
    const clean = await open(page, fresh, "/setup?step=company");
    await expect(noticeHeading(page)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Your website" })).toHaveCount(0);
    expect(await fetches(page)).toEqual([]);
    expect(await n(page, "select 1 from agent_runs")).toBe(0);
    expect(await ackAt(page)).toBeNull();
    await page.getByRole("button", { name: "I understand" }).click(); // @ctl:SETUP.notice.ack
    await expect(companyHeading(page)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.notice.yourdata opens Settings -> Your data, which explains export and delete, with a way back to setup", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "links to Settings → Your data, which explains export and delete in plain words (buttons in BP-23)"
    const clean = await open(page, fresh);
    await expect(noticeHeading(page)).toBeVisible();
    const before = await counter(page);
    // D342: links that load a new page are followed from the keyboard; in Firefox a Playwright
    // mouse click on one logs "Layout was forced..." from Playwright's injected script, not the app.
    await page.getByRole("link", { name: "Your data" }).focus();
    await page.keyboard.press("Enter"); // @ctl:SETUP.notice.yourdata
    await page.waitForURL(/\/data\?from=setup#your-data$/, { waitUntil: "load" }); // D342
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: "Where your data lives" })).toBeVisible();
    const section = page.locator("#your-data");
    await expect(section.getByRole("heading", { name: "Your data" })).toBeVisible();
    await expect(section.getByText(/export/i).first()).toBeVisible();
    await expect(section.getByText(/delete/i).first()).toBeVisible();
    expect(await counter(page)).toBe(before);
    expect(await ackAt(page)).toBeNull();
    await page.getByRole("link", { name: "Back to setup" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/setup/, { waitUntil: "load" }); // D342
    await waitForStorage(page);
    await expect(noticeHeading(page)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup step 2: your company (BP-04a)", () => {
  test("@ctl:SETUP.company.url reads the site and drafts what you sell, who buys it and why, to confirm or edit", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Drafted product, customer, value to confirm or edit"
    const clean = await open(page, acked);
    await expect(companyHeading(page)).toBeVisible();
    await page.getByRole("textbox", { name: "Your website" }).fill("acme-docs.example");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await expect(page.getByLabel("What you sell", { exact: true })).toHaveValue("A search tool for help-center articles");
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue("Support teams at software companies");
    await expect(page.getByLabel("Why they buy it", { exact: true })).toHaveValue("They answer customer questions faster");
    await expect(page.getByRole("radio", { name: "A product" })).toBeChecked();
    const p = await profile(page);
    expect(p).toMatchObject({ product: "A search tool for help-center articles", source: { kind: "url", url: "https://acme-docs.example/" }, confirmed_at: null });
    expect(await n(page, "select 1 from agent_runs where job_type = 'setup_profiler'")).toBe(1);
    expect(await audits(page, "setup.company.draft")).toBe(1);
    // D267: the whole site and public pages about the company are read, the given page first,
    // and never a sign-in page or LinkedIn.
    const read = await fetches(page);
    expect(read[0]).toBe("https://acme-docs.example/");
    expect(read).toEqual(expect.arrayContaining(["https://acme-docs.example/team", "https://podcast.example/priya-raman"]));
    expect(read.filter((u) => /login|linkedin/.test(u))).toEqual([]);
    await expect(page.getByText("Priya Raman", { exact: true })).toBeVisible();
    await expect(page.getByText("Ran a support team for six years")).toBeVisible();
    await page.getByText("What we read: 3 pages").click();
    await expect(page.getByRole("link", { name: "Interview: Priya Raman of Acme Docs" })).toHaveAttribute("href", "https://podcast.example/priya-raman");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.founder.remove a founder we got wrong can be removed, and is gone once saved", async ({ page }) => {
    const clean = await open(page, acked);
    await page.getByRole("textbox", { name: "Your website" }).fill("acme-docs.example");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await page.getByRole("button", { name: "Remove Priya Raman" }).click(); // @ctl:SETUP.company.founder.remove
    await expect(page.getByText("Priya Raman", { exact: true })).toHaveCount(0);
    await expect(companyHeading(page)).toBeFocused();
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    const research = (await profile(page))?.research as { founders: unknown[]; facts: { value: string }[]; pages: unknown[] };
    expect(research.founders).toEqual([]);
    expect(JSON.stringify(research.facts)).not.toContain("Priya");
    expect(research.pages.length).toBe(3);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  for (const [label, site, words] of [
    ["unreachable", "unreachable.example", /couldn't reach your site/i],
    ["blocks robots", "robots.example", /asks robots not to read it/i],
    ["is only a JS shell", "app-shell.example", /javascript/i],
  ] as const) {
    test(`@ctl:SETUP.company.url a site that ${label} gets a plain message and the text path, and setup continues`, async ({ page }) => {
      // @spec: prompts/BP-04a-onboarding-start.md "Given a founder site that is unreachable or blocks robots When step 2 runs Then the founder gets a plain message and the text path, and setup continues."
      const clean = await open(page, acked);
      await page.getByRole("textbox", { name: "Your website" }).fill(site);
      await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
      await expect(page.getByText(words)).toBeVisible();
      await expect(page.getByLabel("What you sell, in about 3 sentences")).toBeVisible();
      expect(await profile(page)).toBeNull();
      await page.getByLabel("What you sell, in about 3 sentences").fill(THREE);
      await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
      await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
      await expect(step3(page)).toBeVisible();
      expect((await profile(page))?.confirmed_at).toBeTruthy();
      expect(clean.errors, clean.errors.join("\n")).toEqual([]);
    });
  }

  test("@ctl:SETUP.company.url a private or invalid address is refused with a field message and nothing is fetched", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "private or invalid address refused"
    const clean = await open(page, acked);
    const field = page.getByRole("textbox", { name: "Your website" });
    await field.fill("http://192.168.1.10");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await expect(page.getByText(/isn't a public website/i)).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("http://192.168.1.10");
    await field.fill("not a website");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await expect(page.getByText(/enter your website's address/i)).toBeVisible();
    expect(await fetches(page)).toEqual([]);
    expect(await n(page, "select 1 from agent_runs")).toBe(0);
    expect(await profile(page)).toBeNull();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.url a site with a planted instruction gives the same draft and changes nothing else", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Gate: both paths save a confirmed profile; the injection fixture changes nothing."
    const clean = await open(page, acked);
    await page.getByRole("textbox", { name: "Your website" }).fill("https://injected.example/");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await expect(page.getByLabel("What you sell", { exact: true })).toHaveValue("A search tool for help-center articles");
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue("Support teams at software companies");
    const actions = await dbQuery<{ action: string }>(page, "select distinct action from audit_log order by 1");
    // Only the setup actions and the row-change audit of the two rows they update (D341).
    expect(actions.map((a) => a.action)).toEqual(["UPDATE memberships", "UPDATE workspaces", "setup.company.draft", "setup.notice.ack"]);
    expect(await n(page, "select 1 from agent_questions")).toBe(0);
    expect(await n(page, "select 1 from jobs")).toBe(0);
    expect(JSON.stringify(await profile(page))).not.toMatch(/attacker|ignore previous/i);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.text writing about 3 sentences gives the confirm screen; empty asks for a sentence", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Writes about 3 sentences"
    const clean = await open(page, acked);
    const toggle = page.getByRole("button", { name: "Write it instead" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click(); // @ctl:SETUP.company.text
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
    await expect(page.getByText("Add a sentence about what you sell")).toBeVisible();
    await expect(page.getByLabel("What you sell, in about 3 sentences")).toBeFocused();
    expect(await profile(page)).toBeNull();
    await page.getByLabel("What you sell, in about 3 sentences").fill(THREE);
    await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
    await expect(page.getByLabel("What you sell", { exact: true })).toHaveValue(/search tool for help-center articles/);
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue(/Support teams at software companies/);
    await expect(page.getByLabel("Why they buy it", { exact: true })).toHaveValue(/answer customer questions faster/);
    expect(await profile(page)).toMatchObject({ source: { kind: "text", text: THREE }, confirmed_at: null });
    expect(await audits(page, "setup.company.draft")).toBe(1);
    expect(await fetches(page)).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.confirm edits and Looks right save the profile and go to step 3", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Edits and confirms"
    const clean = await open(page, acked);
    await writeIt(page);
    await page.getByLabel("Who buys it", { exact: true }).fill("Support leads at SaaS companies");
    await page.getByRole("radio", { name: "A service" }).check(); // @ctl:SETUP.company.confirm
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    const p = await profile(page);
    expect(p).toMatchObject({ customer: "Support leads at SaaS companies", offering_kind: "services", source: { kind: "text", text: THREE } });
    expect(p?.confirmed_at).toBeTruthy();
    expect(await audits(page, "setup.company.confirm")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.confirm a missing answer shows its field message and keeps every edit (UI-17)", async ({ page }) => {
    // @spec: docs/spec/BUG_PREVENTION.md "the error shows and the textarea still has the edits"
    const clean = await open(page, acked);
    await writeIt(page);
    await page.getByLabel("What you sell", { exact: true }).fill("");
    await page.getByLabel("Who buys it", { exact: true }).fill("Support leads (edited)");
    await page.getByLabel("Why they buy it", { exact: true }).fill("Half the reply time (edited)");
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(page.getByText("Add what you sell")).toBeVisible();
    await expect(page.getByLabel("What you sell", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue("Support leads (edited)");
    await expect(page.getByLabel("Why they buy it", { exact: true })).toHaveValue("Half the reply time (edited)");
    expect((await profile(page))?.confirmed_at).toBeNull();
    expect(await audits(page, "setup.company.confirm")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup wizard: Back, resume, idempotency (BP-04a)", () => {
  test("@ctl:SETUP.back Back from step 3 shows step 2 with the saved answers, and Back again shows the notice with no Back", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Previous step with saved answers shown"
    const clean = await open(page, acked);
    await writeIt(page);
    await page.getByLabel("Who buys it", { exact: true }).fill("Support leads at SaaS companies");
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    const before = await counter(page);
    await page.getByRole("button", { name: "Back" }).click(); // @ctl:SETUP.back
    await expect(companyHeading(page)).toBeVisible();
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue("Support leads at SaaS companies");
    await page.getByRole("button", { name: "Back" }).click(); // @ctl:SETUP.back
    await expect(noticeHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
    expect(await counter(page)).toBe(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.back the browser Back button also shows the previous step with saved answers and writes nothing", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Presses Back (or the browser Back button)"
    const clean = await open(page, acked);
    await finishStep2(page);
    const before = await counter(page);
    await page.goBack();
    await expect(companyHeading(page)).toBeVisible();
    await expect(page.getByLabel("What you sell", { exact: true })).toHaveValue(/search tool for help-center articles/);
    expect(await counter(page)).toBe(before);
    expect(await n(page, "select 1 from workspaces where product_profile is not null")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.confirm a founder who leaves at step 3 resumes at step 3, after a reload and after leaving setup", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given a user who leaves setup at step 3 When they return Then setup resumes at step 3, and Settings is never needed to finish."
    const clean = await open(page, acked);
    await finishStep2(page);
    await page.reload();
    await waitForStorage(page);
    await expect(step3(page)).toBeVisible();
    await page.goto("/");
    await waitForStorage(page); // D341: let Today finish loading before leaving (D166 rule)
    await page.goto("/setup");
    await waitForStorage(page);
    await expect(step3(page)).toBeVisible();
    expect(await n(page, "select 1 from settings_local")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.confirm Back, resubmit, refresh and double-click leave one workspace, one Owner and one profile (UI-91)", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given step 2 done When the user presses Back, resubmits, refreshes and double-clicks Continue Then exactly one workspace and one product profile exist (UI-91)."
    const clean = await open(page, acked);
    await finishStep2(page);
    await page.getByRole("button", { name: "Back" }).click(); // @ctl:SETUP.back
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    await page.reload();
    await waitForStorage(page);
    await page.getByRole("button", { name: "Back" }).click(); // @ctl:SETUP.back
    await page.getByRole("button", { name: "Looks right" }).dblclick(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    expect(await n(page, "select 1 from workspaces")).toBe(1);
    expect(await n(page, "select 1 from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
    expect(await n(page, "select 1 from workspaces where product_profile is not null")).toBe(1);
    expect(await audits(page, "setup.company.confirm")).toBe(1);
    expect(await audits(page, "setup.company.draft")).toBe(1);
    expect(await audits(page, "setup.notice.ack")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETUP.company.text a double-clicked Continue saves the draft once", async ({ page }) => {
    // @spec: docs/spec/BUG_PREVENTION.md "Every wizard step is idempotent (action-wrapper key per step and workspace)"
    const clean = await open(page, acked);
    await page.getByRole("button", { name: "Write it instead" }).click(); // @ctl:SETUP.company.text
    await page.getByLabel("What you sell, in about 3 sentences").fill(THREE);
    await page.getByRole("button", { name: "Continue" }).dblclick(); // @ctl:SETUP.company.text
    await expect(page.getByRole("button", { name: "Looks right" })).toBeVisible();
    expect(await audits(page, "setup.company.draft")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a workspace whose BP-04a steps are done opens setup past them", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Setup resumes at the last unfinished step, worked out from saved data (no separate progress table needed)."
    const clean = await open(page, { autoSignedIn: true, fakeStep3: true, setup: "company_done", offering: "services" });
    await expect(step3(page)).toBeVisible();
    expect(await ackAt(page)).not.toBeNull();
    expect(await profile(page)).toMatchObject({ offering_kind: "services" });
    expect((await profile(page))?.confirmed_at).toBeTruthy();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup accessibility (BP-04a step 5)", () => {
  // D342: in Firefox, using a page again after axe has run in it crashes the content process
  // (SIGSEGV; also on main's Settings page, so not this app). There, axe checks an exact copy of
  // the screen (its DOM with scripts removed, the same stylesheets through a <base>) in a second
  // tab that is closed afterwards, so every rule still runs on every screen (the copy finds the
  // same 33 passing rules as the live notice screen, and planted violations). Chromium and
  // WebKit check the live page.
  const axe = async (page: Page) => {
    let target = page;
    if (page.context().browser()?.browserType().name() === "firefox") {
      const html = await page.evaluate(() => {
        const doc = document.documentElement.cloneNode(true) as HTMLElement;
        doc.querySelectorAll("script").forEach((el) => el.remove());
        const base = document.createElement("base");
        base.href = location.href;
        doc.querySelector("head")?.prepend(base);
        return `<!DOCTYPE html>${doc.outerHTML}`;
      });
      target = await page.context().newPage();
      await target.setContent(html, { waitUntil: "load" });
    }
    const builder = new AxeBuilder({ page: target });
    const r = await builder.analyze().finally(() => (target !== page ? target.close() : undefined));
    expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  };

  test("every setup screen has 0 axe violations", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "Gate: axe 0, keyboard path, 320 px reflow."
    const clean = await open(page, fresh);
    await expect(noticeHeading(page)).toBeVisible();
    await axe(page);
    await page.getByRole("button", { name: "I understand" }).click(); // @ctl:SETUP.notice.ack
    await expect(companyHeading(page)).toBeVisible();
    await axe(page);
    await page.getByRole("textbox", { name: "Your website" }).fill("localhost");
    await page.getByRole("button", { name: "Read my site" }).click(); // @ctl:SETUP.company.url
    await expect(page.getByText(/isn't a public website/i)).toBeVisible();
    await axe(page);
    await page.getByRole("button", { name: "Write it instead" }).click(); // @ctl:SETUP.company.text
    await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
    await expect(page.getByText("Add a sentence about what you sell")).toBeVisible();
    await axe(page);
    await page.getByLabel("What you sell, in about 3 sentences").fill(THREE);
    await page.getByRole("button", { name: "Continue" }).click(); // @ctl:SETUP.company.text
    await expect(page.getByRole("button", { name: "Looks right" })).toBeVisible();
    await axe(page);
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    await axe(page);
    await page.goto("/data?from=setup#your-data");
    await waitForStorage(page);
    await axe(page);
    const appErrors = withoutAxeFontFetch(clean.errors); // D368
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });

  test("the whole of steps 1 and 2 works from the keyboard alone", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "keyboard path"
    const clean = await open(page, fresh);
    await expect(noticeHeading(page)).toBeVisible();
    const ack = page.getByRole("button", { name: "I understand" });
    for (let i = 0; i < 12 && !(await ack.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(ack).toBeFocused();
    await page.keyboard.press("Enter"); // @ctl:SETUP.notice.ack
    await expect(companyHeading(page)).toBeVisible();
    const toggle = page.getByRole("button", { name: "Write it instead" });
    for (let i = 0; i < 12 && !(await toggle.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Enter"); // @ctl:SETUP.company.text
    const text = page.getByLabel("What you sell, in about 3 sentences");
    for (let i = 0; i < 6 && !(await text.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(text).toBeFocused();
    await page.keyboard.type(THREE);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Continue" })).toBeFocused();
    await page.keyboard.press("Enter"); // @ctl:SETUP.company.text
    const confirm = page.getByRole("button", { name: "Looks right" });
    await expect(confirm).toBeVisible();
    for (let i = 0; i < 12 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Enter"); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    expect((await profile(page))?.confirmed_at).toBeTruthy();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("every setup screen reflows at 320 px with no sideways scrolling", async ({ page }) => {
    // @spec: prompts/BP-04a-onboarding-start.md "320 px reflow"
    await page.setViewportSize({ width: 320, height: 640 });
    const clean = await open(page, fresh);
    const noSideways = async () => {
      const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(w.scroll).toBeLessThanOrEqual(w.client);
    };
    await expect(noticeHeading(page)).toBeVisible();
    await noSideways();
    await page.getByRole("button", { name: "I understand" }).click(); // @ctl:SETUP.notice.ack
    await expect(companyHeading(page)).toBeVisible();
    await noSideways();
    await writeIt(page);
    await noSideways();
    await page.getByRole("button", { name: "Looks right" }).click(); // @ctl:SETUP.company.confirm
    await expect(step3(page)).toBeVisible();
    await noSideways();
    await page.goto("/data?from=setup#your-data");
    await waitForStorage(page);
    await noSideways();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
