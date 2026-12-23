import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, STORAGE_OPEN_TIMEOUT_MS, scanAxe, withoutAxeFontFetch } from "../_support";

/**
 * The founder journey (two-tier testing, D197, docs/TESTING_TIERS.md).
 *
 * One end-to-end walk through the whole product as a founder meets it, on all three engines.
 * From D197 this replaces the per-control interaction-contract e2e for Tier 2 controls: every
 * prompt that adds a step to the journey extends this file instead of writing a test per
 * control. Tier 1 controls keep their own contract e2e as well.
 *
 * Target journey (sign in with fakes → onboarding → research → drafts → approval → reply).
 * Steps covered here grow prompt by prompt; a step whose screens are not built yet is simply
 * not in this file yet. Covered today, after BP-03a/03d/03e/04a/04b:
 *   1. sign in with the in-browser fakes
 *   2. the founder lands on Today with their workspace
 *   2a. onboarding (BP-04a): the data-use notice, Connect Claude (D264), then step 2 "Your company" by the text path
 *   2b. onboarding (BP-04b): step 3 "Where you are", the sales cycle, step 0 (BP-05a) and step 5 "Time and pace",
 *       then step 8; Today lists what still blocks sending
 *   3. Settings → AI: their own Anthropic key is saved and tested
 *   4. Settings → Sending: Gmail is connected (fake Gmail) and reply capture is healthy
 *   5. the browser database holds the mailbox and the audit trail for both
 * After BP-05a, research starts with step 0 (setup step 4):
 *   6. a seed-stage founder lists 3 best and 3 lost customers, the shared-facts agent (fake
 *      model) finds what they have in common, the founder edits one and confirms, and setup
 *      moves on to step 5; the database holds the finished step 0 and a new config version
 * After BP-06:
 *   7. the founder opens a researched account (directly by its id until BP-05b's list links it)
 *      and sees the company heading and the "Why now" line
 * After BP-16, booking (Settings → Booking):
 *   8. the founder saves their Cal.com booking link, sees the saved line, and the database holds it
 *      with one audit row (the booking capture controls have their own Tier 1 e2e)
 * After BP-07:
 *   9. drafts appear: the account's draft sequence shows its first email with its subject,
 *      sourced and Unverified facts, and the database holds the sequence and its steps
 * After BP-17, meetings (Meetings page):
 *   8. upcoming meeting: the prep kit opens with "Say this" first and sources on every fact
 *   9. after the call: paste notes, the card prefills, confirm; the outcome is saved, a follow-up
 *      draft waits for review and nothing is sent
 *   7. BP-14: an approved LinkedIn step on Today, copy and open, the founder presses Send, Mark sent;
 *      in founder-journey-linkedin.spec.ts until BP-07 merges (needsProvider), then folded in (D499)
 * After BP-15 (reply handling, Tier 2 screens):
 *   8. a reply arrives (as BP-03e's check stores it): Today shows it under Needs you, the founder
 *      opens the reply card, reads their message and "We think they mean", and closes it with
 *      "Don't reply" (Undo offered); Settings shows "Sort replies with AI" off by default
 * After BP-19, the weekly learning loop:
 *   10. Today shows the Last week card (fixture learning: "last_week", a change running at canary
 *      size); the founder presses Keep and the database holds the kept lesson and its decision
 * After BP-18, pipeline (Meetings → Pipeline):
 *  10. a qualified outcome opens a deal; the founder closes it as won with a reason, and the deal and
 *      the account move together (the proof library step joins once BP-06's proof_items is on main)
 * After BP-27, win/loss (Meetings → Pipeline):
 *   10. a decided deal (its outcome confirmed) shows the win/loss call prompt; the founder answers
 *       and confirms; the record is confirmed, "what nearly stopped it" joins the objection log once,
 *       and nothing is sent
 * After BP-25:
 *  11. an account is snoozed until a new signal and followed in the digest (account page), its
 *      card gets "None found" with a note under What argues against (part 2), and Settings
 *      imports the founder's users as evidence (parsed in a Web Worker); no contact is created
 * After BP-24 (onboarding extras):
 *  10. the guided first week saves today's task, Ctrl/⌘K finds an action and "?" lists the keys,
 *      the founder tries the sample company, where the tip of the day names the person who
 *      replied and can be turned off, then goes back to their own workspace
 * Still to add, by the prompt that builds it: the account list and
 * research runs (BP-05b), approval (BP-09), reply handling (BP-15).
 */
const founder = { autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" } as const;

test.describe("founder journey", () => {
  // D579/D589: each journey test walks several screens; Firefox on a shared CI runner passed 30 s in
  // D579: each journey test walks several screens; Firefox on a shared CI runner passed 30 s in
  // step 1 (sign in, setup, key, Gmail). WebKit already gets 90 s (D358); same for all engines.
  test.describe.configure({ timeout: 90_000 });
  test("signs in, saves a key, connects Gmail, and the database records it", async ({ page }) => {
    // D387: five page loads, each reopening the browser database, now take 26-32 s in Firefox
    // (18 s before BP-06's migration) and pass WebKit's 90 s (D358) on a loaded runner: three
    // times each engine's budget. Same steps, same checks.
    test.slow();
    // 1 + 2: sign in with the fakes and land on Today.
    const clean = await gotoApp(page, "/", { ...founder, gmail: "success", claudeStep: true } as Parameters<typeof gotoApp>[2]);
    await expect(page.locator("h1")).toHaveText(/Today/);
    await expect(page.getByText("Lane", { exact: false }).first()).toBeVisible();

    // Wait for the local database to open before leaving a page: leaving while it is still
    // downloading cancels that download, which the clean-page check counts as an error.
    await waitForStorage(page);

    // 2a: onboarding (BP-04a). The data-use notice comes first, then "Your company": the
    // founder writes what they sell and confirms the draft.
    await page.goto("/setup");
    await waitForStorage(page);
    await page.getByRole("button", { name: /i understand/i }).click();
    // D264: Connect Claude is part of setup; a working key moves on by itself.
    await page.getByLabel(/paste your key/i).fill("sk-ant-api03-FAKEE2EKEY");
    await page.getByRole("button", { name: /save and test/i }).click();
    await page.getByRole("button", { name: /write it instead/i }).click();
    await page
      .getByLabel("What you sell, in about 3 sentences")
      .fill("We sell docs search to support teams. They answer customer questions faster. We charge per seat.");
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.getByRole("button", { name: /looks right/i }).click();
    await expect(page.getByRole("button", { name: /looks right/i })).toHaveCount(0);
    const setup = await dbQuery<{ confirmed: string | null; ack: string | null }>(
      page,
      `select w.product_profile->>'confirmed_at' as confirmed, m.data_notice_ack_at::text as ack
         from workspaces w join memberships m on m.workspace_id = w.id and m.role = 'owner'`,
    );
    expect(setup[0].confirmed).not.toBeNull();
    expect(setup[0].ack).not.toBeNull();

    // 2b: onboarding (BP-04b). Stage, sales cycle and pace, then Today lists what still blocks
    // sending (no key or Gmail yet).
    await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
    await page.getByRole("radio", { name: /1–30 paying customers/i }).check();
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.getByRole("radio", { name: /1–3 months/i }).check();
    await page.getByRole("button", { name: /^continue$/i }).click();
    // Step 4 is step 0 (BP-05a, D369): 3 best and 3 lost customers, then confirm the shared facts.
    await expect(page.getByRole("heading", { name: /step 0: your customers/i })).toBeVisible();
    for (const [region, prefix] of [[/best customers/i, "best"], [/lost/i, "lost"]] as const) {
      const r = page.getByRole("region", { name: region });
      for (const i of [1, 2, 3]) {
        await r.getByLabel(/name or domain/i).fill(`${prefix}${i}.example`);
        await r.getByRole("button", { name: /^add$/i }).click();
        await expect(r.getByRole("listitem").filter({ hasText: `${prefix}${i}.example` })).toBeVisible();
      }
    }
    await expect(page.getByRole("list", { name: /shared facts/i }).getByRole("listitem").first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /looks right/i }).click();
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    await page.getByRole("radio", { name: /^20 minutes/i }).check();
    await page.getByRole("button", { name: /^continue$/i }).click();
    // Setup goes on to "How will you send?" (D264). Leaving here, Today still says Finish setup.
    await expect(page.getByRole("heading", { name: /how will you send/i })).toBeVisible();
    await page.goto("/");
    await waitForStorage(page);
    await expect(page.getByText("Nothing can send yet")).toBeVisible();
    await expect(page.getByText("Finish setup", { exact: true })).toBeVisible();
    const pace = await dbQuery<{ stage: string; cycle: string; goal: number; minutes: number }>(
      page,
      `select w.current_stage as stage, w.sales_cycle as cycle, w.weekly_goal as goal, m.time_budget_min as minutes
         from workspaces w join memberships m on m.workspace_id = w.id and m.role = 'owner'`,
    );
    expect(pace[0]).toMatchObject({ stage: "seed", cycle: "1_3m" });
    expect(Number(pace[0].goal)).toBe(3);
    expect(Number(pace[0].minutes)).toBe(20);

    // 3: Settings → AI.
    await page.goto("/settings");
    await waitForStorage(page);
    await page.getByLabel(/anthropic key/i).fill("sk-ant-api03-FAKEE2EKEY");
    await page.getByRole("button", { name: /save and test/i }).click();
    await expect(page.getByText(/key works/i)).toBeVisible();

    // 4: Settings → Sending. Connect Gmail and wait for reply capture to report healthy.
    const sending = page.getByRole("region", { name: /^sending$/i });
    await sending.getByRole("button", { name: /connect gmail/i }).click();
    await expect(page.getByText(/gmail connected: founder@example\.com/i)).toBeVisible();
    await expect(sending.getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });

    // 5: the journey is real only if the browser database agrees with the screen.
    const mailboxes = await dbQuery<{ capture_status: string }>(page, "select capture_status from mailboxes");
    expect(mailboxes).toHaveLength(1);
    expect(mailboxes[0].capture_status).toBe("healthy");
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toContain("gmail.connect");

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("first value: 3 ranked accounts with sourced reasons and preview drafts that never send (BP-10)", async ({ page }) => {
    // 5b: step 2 done; first value streams 3 accounts into Today from the scripted Lane fixture (D432).
    const clean = await gotoApp(page, "/", { ...founder, setupAt: "first_value", firstValue: "three" } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await expect(page.locator("[data-contract='FV.open']")).toHaveCount(3, { timeout: 30_000 });
    await page.locator("[data-contract='FV.open']").first().click();
    await expect(page.getByText(/added at setup/i).first()).toBeVisible();
    const drafts = await dbQuery<{ status: string }>(page, "select s.status from sequences s where s.label = 'first_value'");
    expect(drafts.map((d) => d.status)).toEqual(["draft", "draft", "draft"]);
    expect(await dbQuery(page, "select 1 from sends")).toHaveLength(0);
    await page.locator("[data-contract='FV.continue']").click();
    // Continue setup loads /setup; WebKit takes 11-17 s to reopen the IndexedDB database (D352).
    await page.waitForURL(/\/setup/);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /where you are/i })).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("research step 0: lists customers, confirms the shared facts, and the database records it (BP-05a)", async ({ page }) => {
    // 6: setup is done up to the sales cycle (BP-04a/04b, through the real actions), stage seed.
    const clean = await gotoApp(page, "/setup", { ...founder, setup: "stage_done", stage: "seed" } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /step 0: your customers/i })).toBeVisible();
    for (const [region, prefix] of [[/best customers/i, "best"], [/lost/i, "lost"]] as const) {
      const r = page.getByRole("region", { name: region });
      for (const i of [1, 2, 3]) {
        await r.getByLabel(/name or domain/i).fill(`${prefix}${i}.example`);
        await r.getByRole("button", { name: /^add$/i }).click();
        await expect(r.getByRole("listitem").filter({ hasText: `${prefix}${i}.example` })).toBeVisible();
      }
    }
    const facts = page.getByRole("list", { name: /shared facts/i });
    await expect(facts.getByRole("listitem").first()).toBeVisible({ timeout: 15_000 });
    await facts.getByRole("listitem").first().getByRole("button", { name: /^edit$/i }).click();
    await page.getByRole("textbox", { name: /edit fact/i }).fill("Our best customers run support teams of 10 to 50 people");
    await page.getByRole("button", { name: /^save$/i }).click();
    await page.getByRole("button", { name: /looks right/i }).click();
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();

    const step0 = await dbQuery<{ done: boolean; facts: string[] }>(
      page,
      "select completed_at is not null as done, payload->'facts' as facts from step0_inputs where stage = 'seed'",
    );
    expect(step0).toHaveLength(1);
    expect(step0[0].done).toBe(true);
    expect(step0[0].facts).toContain("Our best customers run support teams of 10 to 50 people");
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["step0.customer.add", "step0.pattern.confirm"]));

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("opens an account: the heading and the Why now line render (BP-06)", async ({ page }) => {
    // 7: a researched account (e2e seed), opened by its id at /accounts/view?id=….
    const cfg = { ...founder, setup: "complete", stage: "seed", account: "researched" } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/accounts/view", cfg);
    await waitForStorage(page);
    const [acct] = await dbQuery<{ id: string }>(page, "select id from accounts where domain_norm = 'acme.example'");
    await page.goto(`/accounts/view?id=${acct.id}`);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { level: 1, name: /acme/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /^why now:/i })).toBeVisible();

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("booking: saves the booking link in Settings and the database records it (BP-16)", async ({ page }) => {
    // 7: Settings → Booking. The link is saved through the action wrapper (booking.link.save).
    const clean = await gotoApp(page, "/settings?section=booking", { ...founder, gmailConnected: true } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await page.getByLabel(/booking link/i).fill("https://cal.com/lane-founder/30min");
    await page.getByRole("button", { name: /^save link$/i }).click();
    await expect(page.getByText("Saved — open it once to check it works")).toBeVisible();
    const ws = await dbQuery<{ booking_url: string; booking_tool: string }>(page, "select booking_url, booking_tool from workspaces");
    expect(ws[0]).toEqual({ booking_url: "https://cal.com/lane-founder/30min", booking_tool: "cal_com" });
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toContain("booking.link.save");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("drafts appear: the account's draft sequence shows on its page (BP-07)", async ({ page }) => {
    // 8: Acme's drafts (e2e seed through the real store) appear under "Draft sequence".
    const cfg = { ...founder, setup: "complete", stage: "seed", account: "researched", drafts: "unverified" } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/accounts/view", cfg);
    await waitForStorage(page);
    const [acct] = await dbQuery<{ id: string }>(page, "select id from accounts where domain_norm = 'acme.example'");
    await page.goto(`/accounts/view?id=${acct.id}`);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /draft sequence/i })).toBeVisible();
    // D394: WebKit reads the drafts in 6-20 s on a loaded runner; wait on the database-open budget.
    await expect(page.getByText("Loading drafts…")).toHaveCount(0, { timeout: STORAGE_OPEN_TIMEOUT_MS });
    await expect(page.getByRole("heading", { name: /first email/i })).toBeVisible();
    await expect(page.getByText(/month-end close/).first()).toBeVisible();
    await expect(page.getByText("Unverified").first()).toBeVisible();
    const steps = await dbQuery<{ n: number }>(
      page,
      "select count(*)::int as n from sequence_steps st join sequences s on s.id = st.sequence_id where s.account_id = $1",
      [acct.id],
    );
    expect(steps[0].n).toBeGreaterThanOrEqual(3);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
  test("meetings: prep kit before the call, outcome card after it, follow-up draft for review (BP-17)", async ({ page }) => {
    // 8: an upcoming meeting's prep kit.
    const clean = await gotoApp(page, "/meetings", { ...founder, seedMeeting: { stage: "seed" } } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await page.getByRole("button", { name: /^open prep$/i }).first().click();
    const kit = page.getByRole("region", { name: "Prep kit" });
    await expect(kit.getByRole("heading").first()).toHaveText("Say this", { timeout: 15_000 });
    await kit.getByRole("button", { name: "Their pains" }).click();
    await expect(kit.locator("#kit-pains").getByText(/Source:/)).toBeVisible();
    expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from meeting_kits"))[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("meetings: after the call, notes prefill the outcome, confirm queues a follow-up draft and sends nothing (BP-17)", async ({ page, browserName }) => {
    // 9: a meeting that has happened.
    const clean = await gotoApp(page, "/meetings", { ...founder, seedMeeting: { stage: "seed", held: true } } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await page.getByRole("button", { name: /^open meeting$/i }).first().click();
    await page.getByRole("button", { name: /paste notes or transcript/i }).click();
    await page.getByLabel(/your notes or the transcript/i).fill("Agreed a working session with the support lead next Friday.");
    await page.getByRole("button", { name: /use these notes/i }).click();
    await expect(page.getByLabel("Next step", { exact: true })).toHaveValue("Working session with the support lead");
    // Design checks (Tier 2): axe clean, and no sideways scroll at 320 px.
    expect((await scanAxe(page, browserName)).violations.map((v) => v.id)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: /^save outcome$/i }).click();
    await expect(page.getByText(/follow-up draft, waiting for your review/i)).toBeVisible();
    const o = await dbQuery<{ confirmed: boolean; followup_status: string }>(page, "select confirmed, followup_status from meeting_outcomes");
    expect(o).toEqual([{ confirmed: true, followup_status: "awaiting_review" }]);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["outcome.prefill", "outcome.confirm"]));
    expect(withoutAxeFontFetch(clean.errors), clean.errors.join("\n")).toEqual([]);
  });

  test("reviews the deck on Today: the AI note shows, a skip with a reason is saved, nothing sends (BP-08)", async ({ page }) => {
    // 9: three accounts wait for the Owner (e2e seed); the founder skips one by key with a reason.
    const cfg = { ...founder, setup: "complete", stage: "seed", seedDeck: { drafts: 3 } } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/", cfg);
    await waitForStorage(page);
    const deck = page.getByRole("region", { name: /review accounts/i });
    await expect(deck.locator("[data-item-id]")).toHaveCount(3);
    await expect(page.getByText(/AI can be wrong on facts/)).toBeVisible();
    await deck.focus();
    await page.keyboard.press("s");
    await page.getByRole("button", { name: /bad timing/i }).click();
    await expect(deck.locator("[data-item-id]")).toHaveCount(2);
    await expect.poll(async () => (await dbQuery<{ reason_code: string }>(page, "select reason_code from review_actions")).map((r) => r.reason_code)).toEqual(["bad_timing"]);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a reply waits under Needs you, its card opens and closes with Don't reply (BP-15)", async ({ page }) => {
    // 8: one reply captured for Dana at Brightwell Freight; "Sort replies with AI" is off (default).
    const reply = { person: "Dana Reyes", company: "Brightwell Freight", email: "dana@brightwell.example.com", text: "Thanks. Can we talk Thursday?", minutesAgo: 40 };
    const clean = await gotoApp(page, "/", { ...founder, seedReplies: [reply] } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    const needsYou = page.getByRole("region", { name: "Needs you" });
    await needsYou.getByRole("button", { name: /review reply/i }).click();
    await expect(needsYou.getByText(reply.text)).toBeVisible();
    await expect(needsYou.getByText(/We think they mean/)).toBeVisible();
    await expect(needsYou.getByText("Dana Reyes, Brightwell Freight · 40 min ago")).toBeVisible();
    await needsYou.getByRole("button", { name: /don.t reply/i }).click();
    await expect(needsYou.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(needsYou.getByText(reply.text)).toHaveCount(0);
    const rows = await dbQuery<{ status: string }>(page, "select status from replies");
    expect(rows).toEqual([{ status: "dont_reply" }]);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toContain("reply.dont");

    await page.goto("/settings");
    await waitForStorage(page);
    await expect(page.getByRole("switch", { name: /sort replies with ai/i })).not.toBeChecked();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("Last week card → Keep: the change is kept and the database records the decision (BP-19)", async ({ page }) => {
    // 10: a change from last week is running at canary size; the founder keeps it from Today.
    const cfg = { ...founder, setup: "complete", stage: "seed", learning: "last_week" } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/", cfg);
    await waitForStorage(page);
    const card = page.getByRole("region", { name: /last week/i });
    await expect(card.getByText(/did last week's change work/i)).toBeVisible();
    await card.getByRole("button", { name: /^keep$/i }).click();
    await expect(card.getByText(/kept/i).first()).toBeVisible();
    const rows = await dbQuery<{ status: string }>(page, "select status from lessons where bucket = 'first_email_length'");
    expect(rows.map((r) => r.status)).toEqual(["kept"]);
    const decisions = await dbQuery<{ decision: string }>(page, "select decision from lesson_decisions");
    expect(decisions.map((r) => r.decision)).toContain("keep");

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("pipeline: a qualified meeting opens a deal; closing it as won needs a reason (BP-18)", async ({ page, browserName }) => {
    // 10: confirm a qualified outcome, then close the deal from the Pipeline view.
    const clean = await gotoApp(page, "/meetings", { ...founder, seedMeeting: { stage: "seed", held: true } } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    await page.getByRole("button", { name: /^open meeting$/i }).first().click();
    await page.getByRole("button", { name: /paste notes or transcript/i }).click();
    await page.getByLabel(/your notes or the transcript/i).fill("Agreed a working session with the support lead next Friday.");
    await page.getByRole("button", { name: /use these notes/i }).click();
    await expect(page.getByLabel("Next step", { exact: true })).toHaveValue("Working session with the support lead");
    await page.getByRole("checkbox", { name: /^qualified/i }).check();
    await page.getByRole("button", { name: /^save outcome$/i }).click();
    await expect(page.getByText(/follow-up draft, waiting for your review/i)).toBeVisible();
    await page.getByRole("button", { name: /^pipeline$/i }).click();
    const deal = page.getByRole("listitem", { name: /^deal: /i }).first();
    await expect(deal).toBeVisible();
    await deal.getByRole("button", { name: /^close as won$/i }).click();
    await deal.getByRole("button", { name: /^save as won$/i }).click();
    await expect(deal.getByRole("alert")).toBeVisible();
    expect(await dbQuery<{ stage: string }>(page, "select stage from deals")).toEqual([{ stage: "qualified" }]);
    await deal.getByLabel(/why did you win/i).selectOption("champion");
    expect((await scanAxe(page, browserName)).violations.map((v) => v.id)).toEqual([]);
    await deal.getByRole("button", { name: /^save as won$/i }).click();
    await expect.poll(() => dbQuery<{ stage: string; close_reason: string }>(page, "select stage, close_reason from deals")).toEqual([{ stage: "won", close_reason: "champion" }]);
    expect(await dbQuery<{ status: string }>(page, "select status from accounts")).toEqual([{ status: "won" }]);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(withoutAxeFontFetch(clean.errors), clean.errors.join("\n")).toEqual([]);
  });

  test("pipeline: a decided deal's win/loss prompt is answered and confirmed, feeding the objection log (BP-27)", async ({ page, browserName }) => {
    // 10: from the confirmed outcome to the win/loss call.
    const clean = await gotoApp(page, "/meetings?filter=pipeline", {
      ...founder,
      setup: "complete",
      stage: "seed",
      seedBp27: { closedDeal: { daysAgo: 0 } },
    } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    const card = page.getByRole("region", { name: /win\/loss/i });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByLabel(/why now/i).fill("Their support team doubled");
    await card.getByLabel(/nearly stopped/i).fill("Security review took three weeks");
    expect((await scanAxe(page, browserName)).violations.map((v) => v.id)).toEqual([]);
    await card.getByRole("button", { name: /confirm answers/i }).click();
    await expect(page.getByRole("status")).toContainText(/win\/loss confirmed/i);
    await expect.poll(async () => (await dbQuery<{ status: string }>(page, "select status from winloss_records"))[0]?.status).toBe("confirmed");
    expect(await dbQuery<{ text: string }>(page, "select text from objections where source = 'winloss'")).toEqual([{ text: "Security review took three weeks" }]);
    await expect(page.getByText(/seen 1 time/i).first()).toBeVisible();
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(withoutAxeFontFetch(clean.errors), clean.errors.join("\n")).toEqual([]);
  });

  test("research extras: snooze and follow an account, import your own evidence (BP-25)", async ({ page }) => {
    // 11: an account from the list is snoozed until a new signal and followed in the digest; then
    // Settings imports the founder's users as evidence (no contact is created).
    const cfg = { ...founder, setup: "complete", stage: "seed", accounts: "list" } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/accounts", cfg);
    await waitForStorage(page);
    // An account not approved yet (Snooze is offered only before approval).
    const [pick] = await dbQuery<{ name: string }>(page, "select name from accounts where status in ('universe', 'watch', 'queued') order by name limit 1");
    await page.locator('tbody [data-contract="LIST.row"]').filter({ hasText: pick.name }).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/accounts\/view\/?\?id=/);
    await waitForStorage(page);
    await page.locator("[data-contract='ACCT.snooze']").click();
    await page.getByRole("radio", { name: /until a new signal/i }).check();
    await page.locator("[data-contract='ACCT.snooze.confirm']").click();
    await expect(page.getByText(/snoozed until a new signal/i).first()).toBeVisible();
    await page.locator("[data-contract='ACCT.follow']").click();
    await page.getByRole("radio", { name: /daily digest/i }).check();
    await expect(page.getByText(/^following/i).first()).toBeVisible();
    const acct = await dbQuery<{ sig: boolean; timing: string }>(
      page,
      "select a.snooze_signal as sig, f.timing from accounts a join account_follows f on f.account_id = a.id",
    );
    expect(acct).toEqual([{ sig: true, timing: "digest" }]);
    // 11b (BP-25 part 2, D583): the card needs What argues against before review; research has
    // not searched for counter-evidence here, so "None found" needs the founder's note.
    await expect(page.getByText("One more answer needed").first()).toBeVisible();
    await page.locator("[data-contract='DISCONF.none']").click();
    await page.getByRole("textbox", { name: /note/i }).fill("Checked their reviews and forum: nothing argues against.");
    await page.locator("[data-contract='DISCONF.none.save']").click();
    await expect(page.getByText(/none found: checked their reviews/i).first()).toBeVisible();
    await expect(page.getByText("One more answer needed")).toHaveCount(0);
    expect(await dbQuery<{ n: number }>(page, "select count(*)::int as n from account_hypotheses where against_none_found and against_none_note is not null")).toEqual([{ n: 1 }]);

    await page.goto("/settings");
    await waitForStorage(page);
    const people = await dbQuery<{ n: number }>(page, "select count(*)::int as n from people");
    await page.locator("[data-contract='EVID.import']").click();
    await page.getByLabel(/what is this list/i).selectOption("users");
    const file = '"name","email","company_domain","note"\r\n"Dana Lee","dana@oldco.example","oldco.example","=HYPERLINK(1)"\r\n"Bad Row","not-an-email","x.example",""\r\n';
    await page.getByLabel(/csv file/i).setInputFiles({ name: "users.csv", mimeType: "text/csv", buffer: Buffer.from(file) });
    await expect(page.getByText(/row 3/i).first()).toBeVisible();
    await expect(page.getByText(/source: founder/i).first()).toBeVisible();
    expect(await dbQuery<{ n: number }>(page, "select count(*)::int as n from sources where provenance = 'founder_input'")).toEqual([{ n: 1 }]);
    expect(await dbQuery<{ n: number }>(page, "select count(*)::int as n from people")).toEqual(people);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["account.snooze", "account.follow", "account.disconfirm.none"]));

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("first week guide, command menu, shortcut sheet, sample company and tip of the day (BP-24)", async ({ page }) => {
    const clean = await gotoApp(page, "/", founder);
    await waitForStorage(page);
    // 10a: the guided first week saves progress.
    const week = page.getByRole("region", { name: /your first week/i });
    await expect(week).toContainText("0 of 7 done");
    await week.getByRole("button", { name: /mark as done/i }).click();
    await expect(week).toContainText("1 of 7 done");
    const guide = await dbQuery<{ done: number }>(page, "select jsonb_array_length(value->'done') as done from settings_local where name = 'guide'");
    expect(Number(guide[0].done)).toBe(1);

    // 10b: Ctrl+K (⌘K on a Mac) opens the command menu over the browser's own shortcut.
    const mac = await page.evaluate(() => /Mac|iPhone|iPad/i.test(`${navigator.platform} ${navigator.userAgent}`));
    await page.keyboard.press(mac ? "Meta+k" : "Control+k");
    const menu = page.getByRole("dialog", { name: /find an action/i });
    await expect(menu).toBeVisible();
    await menu.getByLabel(/type what you want to do/i).fill("accounts");
    await menu.getByRole("button", { name: /go to accounts/i }).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await waitForStorage(page);
    // "?" opens the shortcut sheet.
    await page.locator("body").press("?");
    await expect(page.getByRole("dialog", { name: /keyboard shortcuts/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // 10c: the sample company: Today's tip names the person who replied, and tips can be turned off.
    await page.goto("/settings");
    await waitForStorage(page);
    await page.waitForLoadState("networkidle"); // a reload follows: let lazy chunks finish (D579)
    await page.getByRole("button", { name: /try the sample company/i }).click();
    await waitForStorage(page);
    await page.goto("/");
    await waitForStorage(page);
    const tip = page.getByRole("region", { name: /tip of the day/i });
    await expect(tip).toContainText("Dana Okafor replied.", { timeout: 30_000 }); // D221: WebKit reads the sample tip slowly
    await expect(tip.getByRole("link")).toHaveAttribute("href", /^https:\/\//);
    await tip.getByRole("button", { name: /turn off tips/i }).click();
    await expect(page.getByText(/tips are off/i)).toBeVisible();
    const pref = await dbQuery<{ v: boolean }>(page, "select value as v from settings_local where name = 'tips_enabled'");
    expect(pref[0].v).toBe(false);
    await page.waitForLoadState("networkidle"); // a reload follows: let lazy chunks finish (D579)
    await page.getByRole("button", { name: /back to my workspace/i }).click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toHaveCount(0);

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
