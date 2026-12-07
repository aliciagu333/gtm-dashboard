import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, type E2EConfig } from "../_support";

// BP-10 tests-first (tests-ahead draft, D431): the founder-day smoke (BR-12), switched on by BP-10
// and run by `verify:full` (tooling/verify.mjs rung "founder-day") after every later prompt, on the
// production build, on Chromium and WebKit. One founder's day on the fakes: sign in with Google →
// backup verified → setup → first value → review → approve → (send to a test recipient: BP-12b
// adds that leg; until then the day stops at approval) → reload, and everything is still there.
// Controls are driven through the ids earlier prompts registered (BP-01b, BP-04a, BP-08, BP-09).
//
// E2E config the app must honour (never in production):
//   signin: "success" (BP-01b), firstValue: "three" (BP-10), founderDay: true — every fake the day needs
//   (Drive, research, model with recorded replies, Gmail sink for BP-12b's leg) answers instantly.
type Cfg = E2EConfig & { firstValue?: "three"; founderDay?: boolean };
const cfg: Cfg = { signin: "success", email: "founder@example.com", name: "Founder Example", firstValue: "three", founderDay: true };
const go = (page: Page, path: string) => gotoApp(page, path, cfg as E2EConfig);

test.describe("Founder-day smoke (BR-12)", () => {
  test("a founder's day end to end, then a reload keeps everything", async ({ page, browserName }) => {
    // @spec: prompts/BP-10-first-value.md "The founder-day smoke script (BR-12) on the fakes: sign in with Google → backup verified → setup → first value → review → approve → send to a test recipient (BP-12b completes the send leg; until then it stops at approval) → reload and confirm everything is still there"
    test.skip(browserName === "firefox", "BP-10 runs the founder-day smoke on Chromium and WebKit");
    test.setTimeout(180_000);
    const clean = await go(page, "/");

    // Sign in with Google (fake) and see the backup verified.
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page.getByText("Founder Example")).toBeVisible();
    await waitForStorage(page);
    await expect(page.getByText(/backed up|backup verified/i).first()).toBeVisible({ timeout: 30_000 });

    // Setup: notice, company site (BP-04a), then first value streams in (BP-10).
    await page.locator("[data-contract='SETUP.notice.ack']").click();
    await page.locator("[data-contract='SETUP.company.url']").fill("https://docs.getonlane.com");
    await page.locator("[data-contract='SETUP.company.confirm']").click();
    await expect(page.locator("[data-contract='FV.open']")).toHaveCount(3, { timeout: 60_000 });
    await page.locator("[data-contract='FV.continue']").click();

    // Review and approve one account (BP-08, BP-09).
    await page.goto("/");
    await waitForStorage(page);
    await page.locator("[data-contract='DECK.approve']").first().click({ timeout: 30_000 });
    await expect(page.locator("[data-contract='DECK.undo']").first()).toBeVisible();

    // Reload: the approval and the accounts are still there.
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByText(/approved/i).first()).toBeVisible({ timeout: 30_000 });
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
