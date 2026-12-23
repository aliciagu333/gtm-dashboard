import { test, expect } from "@playwright/test";
import { openBp26, readDb, n } from "./_bp26";

// BP-26 part 1 (D596): Outlook connect / disconnect (Setup → inbox step) and other-channel tracks
// (Setup). One test per interaction-contract row, tagged @ctl:<ID>, asserting the screen AND the
// database (BR-2). v1 has one founder per workspace (D118): every control is the Owner's. The part 2
// controls (bulk region, not-now, slots, OOO delegate, referral, re-engage, no-show) and the SEC-50
// re-test with MSAL loaded moved verbatim to bp-26-sending-extras.post.spec.ts (needsProvider, D596).
// Nothing here sends: Outlook is the in-browser fake.

test.describe("Setup → inbox step: Outlook (BP-26, F-S4-01)", () => {
  test("@ctl:INBOX.outlook Connect Outlook: connected, a mailbox row with mail_provider outlook, no token stored", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookMsal: "ok" });
    await page.locator("[data-contract='INBOX.outlook']").click(); // @ctl:INBOX.outlook
    await expect(page.getByText(/Outlook connected/i)).toBeVisible();
    await expect(page.getByText(/no Reply watcher|checks? for replies while the app is open/i)).toBeVisible();
    expect(await readDb<{ mail_provider: string }>(page, "select mail_provider from mailboxes")).toEqual([{ mail_provider: "outlook" }]);
    expect(await n(page, "select 1 from audit_log where action like 'inbox.outlook%'")).toBeGreaterThanOrEqual(1);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toMatch(/TESTONLY|accessToken|msal\./i);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:INBOX.outlook a tenant that needs admin approval gets a plain message and the manual path; nothing saved", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookMsal: "admin_approval" });
    await page.locator("[data-contract='INBOX.outlook']").click(); // @ctl:INBOX.outlook
    await expect(page.getByText(/admin|organi[sz]ation|IT/i).first()).toBeVisible();
    await expect(page.getByText(/AADSTS/)).toHaveCount(0);
    // D247: on the inbox step the step's own "Copy and send yourself" is on screen too; the manual
    // path this row asks for is the Outlook panel's own.
    await expect(page.getByRole("region", { name: /outlook/i }).getByRole("button", { name: /send by hand|copy and send|manual/i })).toBeVisible();
    expect(await n(page, "select 1 from mailboxes")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:INBOX.outlook.off Disconnect Outlook: back to the inbox step, mailbox paused, queued sends blocked, audit row", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookConnected: { queuedSends: 2 } });
    const audit0 = await n(page, "select 1 from audit_log");
    await page.locator("[data-contract='INBOX.outlook.off']").click(); // @ctl:INBOX.outlook.off
    await expect(page.locator("[data-contract='INBOX.outlook']")).toBeVisible();
    expect(await n(page, "select 1 from mailboxes where paused_reason is not null")).toBe(1);
    expect(await n(page, "select 1 from sends where status = 'sent'")).toBe(0);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup → other channels (BP-26, F-S4-14)", () => {
  test("@ctl:TRACK.channel ticking a warm-intros item saves it and shows that track's next step", async ({ page }) => {
    const clean = await openBp26(page, "/setup");
    await page.getByText("Other channels (optional)").click(); // D268: folded so setup stays short
    const track = page.getByRole("region", { name: /warm intros/i });
    for (const name of [/warm intros/i, /events|dinners/i, /group chats/i, /demo slots/i]) await expect(page.getByRole("region", { name })).toBeVisible();
    const before = await track.getByTestId("next-step").innerText();
    await track.locator("[data-contract='TRACK.channel']").first().check(); // @ctl:TRACK.channel
    await expect(track.getByTestId("next-step")).not.toHaveText(before);
    expect(await n(page, "select 1 from track_items where track = 'warm_intros' and done_at is not null")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
