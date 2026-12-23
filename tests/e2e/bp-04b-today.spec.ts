import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, scanAxe, type E2EConfig } from "./_support";

// BP-04b tests-first (tests-ahead draft): Today's first-run agent card (and Help), and the
// Blockers panel. Controls: SETUP.agentcard.ok, HELP.agentcard, BLOCKER.action.
//
// E2E config (BP-04b): setup "complete" + stage (see bp-04b-settings.spec.ts);
//   agentCardSeen: true      the card was dismissed earlier
//   claudeKey: true          a key is saved in the key store
//   backupVerified: true     a verified backup row exists
// and BP-03e's gmail / gmailConnected for the Gmail blocker.

type Cfg = E2EConfig & {
  setup?: "complete";
  stage?: "pre_seed" | "seed" | "series_a_plus";
  agentCardSeen?: boolean;
  claudeKey?: boolean;
  backupVerified?: boolean;
  /** D269: the footer's legal details are saved (without them Today keeps "Finish setup"). */
  legalIdentity?: boolean;
  gmail?: "success" | "partial_scopes" | "admin_block";
  gmailConnected?: boolean;
};
const done: Cfg = { autoSignedIn: true, setup: "complete", stage: "seed" };

const changeCounter = async (page: Page) =>
  (await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'"))[0].v;

test.describe("Agent card (BP-04b, F-S1-07)", () => {
  test("@ctl:SETUP.agentcard.ok the first visit to Today shows what the agent does and never does; Got it saves the seen flag", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md acceptance 4 and SETUP.agentcard.ok
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: false } as E2EConfig);
    await waitForStorage(page);
    const card = page.getByRole("region", { name: /what the agent does/i });
    await expect(card).toBeVisible();
    await expect(card).toContainText(/finds/i);
    await expect(card).toContainText(/drafts/i);
    await expect(card).toContainText(/prepares/i);
    await expect(card).toContainText(/never sends .*without your approval/i);
    await expect(card).toContainText(/never sends on LinkedIn/i);
    await expect(card).toContainText(/you press Send/i);
    expect((await dbQuery<{ s: unknown }>(page, "select agent_card_seen_at as s from memberships where role = 'owner'"))[0].s).toBeNull();
    await card.getByRole("button", { name: /got it/i }).click(); // @ctl:SETUP.agentcard.ok
    await expect(card).toHaveCount(0);
    expect((await dbQuery<{ s: unknown }>(page, "select agent_card_seen_at as s from memberships where role = 'owner'"))[0].s).not.toBeNull();
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: /what the agent does/i })).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:HELP.agentcard reopens the same card from Help and changes nothing", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md HELP.agentcard "The same card | None"
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: true } as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: /what the agent does/i })).toHaveCount(0);
    const before = await changeCounter(page);
    await page.getByRole("button", { name: /^help$/i }).click();
    await page.getByRole("button", { name: /what the agent does/i }).click(); // @ctl:HELP.agentcard
    const card = page.getByRole("region", { name: /what the agent does/i }).or(page.getByRole("dialog", { name: /what the agent does/i }));
    await expect(card).toBeVisible();
    await expect(card).toContainText(/never sends on LinkedIn/i);
    expect(await changeCounter(page)).toBe(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Blockers panel (BP-04b, GC-A7 shown)", () => {
  test("@ctl:BLOCKER.action no Gmail, no key, no verified backup: each item has a status and one working action", async ({ page }) => {
    // @spec: prompts/BP-04b-stage-pace-defaults.md acceptance 7; SCREENS_SPEC §1 item 2
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: true, gmail: "success" , claudeStep: true } as Parameters<typeof gotoApp>[2]);
    await waitForStorage(page);
    const panel = page.getByRole("region", { name: "Nothing can send yet" });
    await expect(panel).toBeVisible();
    const gmail = panel.getByRole("listitem").filter({ hasText: "Connect Gmail" });
    const key = panel.getByRole("listitem").filter({ hasText: "Add your Claude key" });
    const backup = panel.getByRole("listitem").filter({ hasText: "Backups" });
    await expect(gmail).toContainText("Not done");
    await expect(key).toContainText("Not done");
    await expect(backup).toContainText("Not verified");
    for (const item of [gmail, key, backup]) await expect(item.getByRole("button").or(item.getByRole("link"))).toHaveCount(1);

    const audit0 = Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n);
    await gmail.getByRole("button", { name: /^connect$/i }).click(); // @ctl:BLOCKER.action
    await expect(page.getByRole("status")).toContainText(/gmail connected|connected/i);
    await expect(panel.getByRole("listitem").filter({ hasText: "Connect Gmail" })).toHaveCount(0);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from mailboxes"))[0].n)).toBe(1);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n)).toBeGreaterThan(audit0);

    await key.getByRole("button", { name: /add key/i }).or(key.getByRole("link", { name: /add key/i })).click(); // @ctl:BLOCKER.action
    // D264: "Add key" opens setup's guided Connect Claude step, not Settings.
    await expect(page).toHaveURL(/\/setup\?step=claude/);
    await waitForStorage(page); // D166/D358: setup opens storage again after the move
    await expect(page.getByLabel(/paste your key/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BLOCKER.action Backups · Fix runs a backup check and the item clears", async ({ page }) => {
    // @spec: prompts/BP-04b scope "Backups · Not verified · Fix"
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: true, signin: "success", claudeKey: true, gmailConnected: true, legalIdentity: true } as E2EConfig);
    await waitForStorage(page);
    const panel = page.getByRole("region", { name: "Nothing can send yet" });
    const backup = panel.getByRole("listitem").filter({ hasText: "Backups" });
    await expect(backup).toContainText("Not verified");
    await backup.getByRole("button", { name: /^fix$/i }).click(); // @ctl:BLOCKER.action
    await expect(page.getByRole("status")).toContainText(/backed up|verified/i, { timeout: 15000 });
    await expect(page.getByRole("region", { name: "Nothing can send yet" })).toHaveCount(0);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from backups where verified_at is not null"))[0].n)).toBeGreaterThan(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BLOCKER.action a failed action gives a plain reason and Try again", async ({ page }) => {
    // @spec: prompts/BP-04b BLOCKER.action "Action fails: plain reason and 'Try again'"
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: true, gmail: "admin_block" } as E2EConfig);
    await waitForStorage(page);
    const panel = page.getByRole("region", { name: "Nothing can send yet" });
    const gmail = panel.getByRole("listitem").filter({ hasText: "Connect Gmail" });
    await gmail.getByRole("button", { name: /^connect$/i }).click(); // @ctl:BLOCKER.action
    await expect(gmail).toContainText(/admin|blocked|not allowed/i);
    await expect(gmail.getByRole("button", { name: /try again/i })).toBeVisible();
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from mailboxes"))[0].n)).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("with every blocker cleared the panel is gone", async ({ page }) => {
    // @spec: docs/design/SCREENS_SPEC.md §1 item 2 "Blockers appear only when something stops sending"
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: true, claudeKey: true, backupVerified: true, gmailConnected: true, legalIdentity: true } as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("region", { name: "Nothing can send yet" })).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("Today with the card and blockers passes axe and reflows at 320 px", async ({ page, browserName }) => {
    // @spec: prompts/BP-04b design_checks
    await page.setViewportSize({ width: 320, height: 800 });
    const clean = await gotoApp(page, "/", { ...done, agentCardSeen: false } as E2EConfig);
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: /what the agent does/i })).toBeVisible();
    // D579: Today now also loads the tip, guide and review helpers; Firefox scans a static copy (D664).
    expect((await scanAxe(page, browserName)).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const appErrors = withoutAxeFontFetch(clean.errors); // D368
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });
});
