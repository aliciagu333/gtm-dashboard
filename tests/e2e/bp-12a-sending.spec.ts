import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, type E2EConfig } from "./_support";

// BP-12a tests-first (tests-ahead draft, D451): Settings → Sending, the daily limit field
// (lower only). The control asserts the screen AND the browser database (BR-2).
// Controls: SEND.cap.lower.
//
// E2E config the app must honour (never in production):
//   gmailConnected: true                       (BP-03e) the founder's Gmail mailbox is connected
//   mailbox: { cleanDays: number; dailyCap }   the mailbox's ramp position and current limit
type Cfg = E2EConfig & { setup?: "complete"; gmailConnected?: boolean; mailbox?: { cleanDays: number; dailyCap: number } };
const go = (page: Page, path: string, cfg: Cfg) => gotoApp(page, path, cfg as E2EConfig);
const base: Cfg = { autoSignedIn: true, setup: "complete", gmailConnected: true, mailbox: { cleanDays: 6, dailyCap: 20 } };
const cap = async (page: Page) => (await dbQuery<{ c: number }>(page, "select daily_cap as c from mailboxes"))[0].c;
const auditN = async (page: Page, action: string) =>
  (await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = $1", [action]))[0].n;

test.describe("Settings → Sending: daily limit (BP-12a, GC-B1)", () => {
  test("@ctl:SEND.cap.lower lowering the daily limit saves it, shows it, and writes an audit row", async ({ page }) => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "SEND.cap.lower | Daily limit field (lower only) | Owner | Settings → Sending | Lowers it and saves | New limit shown | mailboxes.daily_cap; audit row"
    const clean = await go(page, "/settings", base);
    await waitForStorage(page);
    const field = page.locator("[data-contract='SEND.cap.lower']"); // @ctl:SEND.cap.lower
    await field.getByRole("spinbutton").fill("12");
    await field.getByRole("button", { name: /save/i }).click();
    await expect(field.getByText(/12/).first()).toBeVisible();
    expect(await cap(page)).toBe(12);
    expect(await auditN(page, "send.cap.lower")).toBe(1);
    const axe = await new AxeBuilder({ page }).include("[data-contract='SEND.cap.lower']").analyze();
    expect(axe.violations).toEqual([]);
    const appErrors = withoutAxeFontFetch(clean.errors); // D368
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });

  test("@ctl:SEND.cap.lower a limit above the ramp or above 30 is refused with the reason, and nothing changes", async ({ page }) => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Above the ramp or 30: refused with the reason"
    await go(page, "/settings", base);
    await waitForStorage(page);
    const field = page.locator("[data-contract='SEND.cap.lower']"); // @ctl:SEND.cap.lower
    for (const v of ["25", "31"]) {
      await field.getByRole("spinbutton").fill(v);
      await field.getByRole("button", { name: /save/i }).click();
      await expect(field.getByRole("alert").or(field.locator("[aria-invalid='true']")).first()).toBeVisible();
      expect(await cap(page)).toBe(20);
    }
    expect(await auditN(page, "send.cap.lower")).toBe(0);
  });
});
