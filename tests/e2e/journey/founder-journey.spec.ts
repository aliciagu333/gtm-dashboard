import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "../_support";

/**
 * The founder journey (two-tier testing, D195, docs/TESTING_TIERS.md).
 *
 * One end-to-end walk through the whole product as a founder meets it, on all three engines.
 * From D195 this replaces the per-control interaction-contract e2e for Tier 2 controls: every
 * prompt that adds a step to the journey extends this file instead of writing a test per
 * control. Tier 1 controls keep their own contract e2e as well.
 *
 * Target journey (sign in with fakes → onboarding → research → drafts → approval → reply).
 * Steps covered here grow prompt by prompt; a step whose screens are not built yet is simply
 * not in this file yet. Covered today, after BP-03a/03d/03e:
 *   1. sign in with the in-browser fakes
 *   2. the founder lands on Today with their workspace
 *   3. Settings → AI: their own Anthropic key is saved and tested
 *   4. Settings → Sending: Gmail is connected (fake Gmail) and reply capture is healthy
 *   5. the browser database holds the mailbox and the audit trail for both
 * Still to add, by the prompt that builds it: onboarding (BP-04a/04b), research (BP-05a/05b),
 * drafts (BP-07), approval (BP-09), reply handling (BP-15).
 */
const founder = { autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" } as const;

test.describe("founder journey", () => {
  test("signs in, saves a key, connects Gmail, and the database records it", async ({ page }) => {
    // 1 + 2: sign in with the fakes and land on Today.
    const clean = await gotoApp(page, "/", { ...founder, gmail: "success" });
    await expect(page.locator("h1")).toHaveText(/Today/);
    await expect(page.getByText("Lane", { exact: false }).first()).toBeVisible();

    // 3: Settings → AI. Wait for the local database to open first: leaving Today while it is
    // still downloading cancels that download, which the clean-page check counts as an error.
    await waitForStorage(page);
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
});
