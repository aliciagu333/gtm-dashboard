import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "../_support";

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
 *   2a. onboarding (BP-04a): the data-use notice, then step 2 "Your company" by the text path
 *   2b. onboarding (BP-04b): step 3 "Where you are", the sales cycle, step 0 (BP-05a) and step 5 "Time and pace",
 *       landing on Today with what still blocks sending
 *   3. Settings → AI: their own Anthropic key is saved and tested
 *   4. Settings → Sending: Gmail is connected (fake Gmail) and reply capture is healthy
 *   5. the browser database holds the mailbox and the audit trail for both
 * After BP-05a, research starts with step 0 (setup step 4):
 *   6. a seed-stage founder lists 3 best and 3 lost customers, the shared-facts agent (fake
 *      model) finds what they have in common, the founder edits one and confirms, and setup
 *      moves on to step 5; the database holds the finished step 0 and a new config version
 * After BP-16, booking (Settings → Booking):
 *   7. the founder saves their Cal.com booking link, sees the saved line, and the database holds it
 *      with one audit row (the booking capture controls have their own Tier 1 e2e)
 * After BP-25:
 *   8. an account is snoozed until a new signal and followed in the digest (account page), and
 *      Settings imports the founder's users as evidence; no contact is created
 * Still to add, by the prompt that builds it: the account list and
 * research runs (BP-05b), drafts (BP-07), approval (BP-09), reply handling (BP-15).
 */
const founder = { autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" } as const;

test.describe("founder journey", () => {
  // D579/D589: each journey test walks several screens; Firefox on a shared CI runner passed 30 s in
  // step 1 (sign in, setup, key, Gmail). WebKit already gets 90 s (D358); same for all engines.
  test.describe.configure({ timeout: 90_000 });
  test("signs in, saves a key, connects Gmail, and the database records it", async ({ page }) => {
    // 1 + 2: sign in with the fakes and land on Today.
    const clean = await gotoApp(page, "/", { ...founder, gmail: "success" });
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
    await expect(page).toHaveURL(/\/$/);
    await waitForStorage(page);
    await expect(page.getByText("Nothing can send yet")).toBeVisible();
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

  test("research extras: snooze and follow an account, import your own evidence (BP-25)", async ({ page }) => {
    // 8: an account from the list is snoozed until a new signal and followed in the digest; then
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
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["account.snooze", "account.follow"]));

    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
