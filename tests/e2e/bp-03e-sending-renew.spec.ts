import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "./_support";

// BP-03e review fixes (D336): Google's browser sign-in lasts about an hour and renews only from a
// click, so "Start sending" asks Google again when this tab has no fresh Gmail access (after a
// reload); and a paused mailbox (access ended, admin block, missing scope) has a "Reconnect Gmail"
// button. Screen and database are both checked (BR-2).

const sending = (page: import("@playwright/test").Page) => page.getByRole("region", { name: /^sending$/i });

test.describe("Settings -> Sending renewals (BP-03e)", () => {
  test("@ctl:SEND.session.start after a reload asks Google again, then starts the session", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, gmailTokenMissing: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await expect(sending(page).getByText(/let this tab use gmail again/i)).toBeVisible({ timeout: 15000 });
    await sending(page).getByRole("button", { name: /start sending/i }).click(); // @ctl:SEND.session.start
    await expect(sending(page).getByText(/sending until/i)).toBeVisible();
    await expect(sending(page).getByText(/^replies: healthy/i)).toBeVisible();
    const audit = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = 'send.session.start'");
    expect(audit[0].n).toBe(1);
    const mb = await dbQuery<{ checked: boolean }>(page, "select last_check_ok_at is not null as checked from mailboxes");
    expect(mb[0].checked).toBe(true);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:GMAIL.connect Reconnect Gmail clears a paused mailbox", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, gmailPaused: "needs_sign_in" });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await expect(sending(page).getByText(/google access ended/i)).toBeVisible({ timeout: 15000 });
    await sending(page).getByRole("button", { name: /reconnect gmail/i }).click(); // @ctl:GMAIL.connect
    await expect(sending(page).getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });
    const rows = await dbQuery<{ paused: string | null; n: number }>(page, "select paused_reason as paused, (select count(*)::int from mailboxes) as n from mailboxes");
    expect(rows).toEqual([{ paused: null, n: 1 }]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
