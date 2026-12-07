import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "./_support";

// BP-03e: Settings -> Sending. Connect Gmail (send + read), capture health, send sessions,
// the "Couldn't confirm this sent" card and the Reply watcher guide. Gmail is the in-browser
// fake in e2e (real www.googleapis.com only outside e2e). Every control asserts the screen AND
// the browser database (BR-2). Controls: GMAIL.connect, SEND.session.start,
// SEND.unknown.decide, WATCHER.setup, CAPTURE.view.

const sending = (page: import("@playwright/test").Page) => page.getByRole("region", { name: /^sending$/i });

test.describe("Settings -> Sending (BP-03e)", () => {
  test("@ctl:GMAIL.connect connects Gmail: Checking… then Healthy, scopes and audit saved", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmail: "success" });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await sending(page).getByRole("button", { name: /connect gmail/i }).click(); // @ctl:GMAIL.connect
    await expect(page.getByText(/gmail connected: founder@example\.com/i)).toBeVisible();
    await expect(sending(page).getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });
    const rows = await dbQuery<{ scopes: string; capture_status: string }>(page, "select array_to_string(scopes_granted, ' ') as scopes, capture_status from mailboxes");
    expect(rows).toHaveLength(1);
    expect(rows[0].scopes).toContain("gmail.send");
    expect(rows[0].scopes).toContain("gmail.readonly");
    expect(rows[0].capture_status).toBe("healthy");
    const audit = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = 'gmail.connect'");
    expect(audit[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:GMAIL.connect with a scope unticked explains why and connects nothing", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmail: "partial_scopes" });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await sending(page).getByRole("button", { name: /connect gmail/i }).click(); // @ctl:GMAIL.connect
    await expect(page.getByText(/we need send and read to stop on replies/i)).toBeVisible();
    const rows = await dbQuery<{ n: number }>(page, "select count(*)::int as n from mailboxes");
    expect(rows[0].n).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:GMAIL.connect blocked by a Workspace admin shows the trust guide", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmail: "admin_block" });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await sending(page).getByRole("button", { name: /connect gmail/i }).click(); // @ctl:GMAIL.connect
    await expect(sending(page).getByText(/admin/i).first()).toBeVisible();
    await expect(sending(page).getByText(/trust this app/i)).toBeVisible();
    const rows = await dbQuery<{ n: number }>(page, "select count(*)::int as n from mailboxes");
    expect(rows[0].n).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEND.session.start starts a send session until a time and records it", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await expect(sending(page).getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });
    await sending(page).getByRole("button", { name: /start sending/i }).click(); // @ctl:SEND.session.start
    await expect(sending(page).getByText(/sending until/i)).toBeVisible();
    await expect(sending(page).getByRole("button", { name: /keep sending/i })).toBeVisible();
    const audit = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = 'send.session.start'");
    expect(audit[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEND.unknown.decide \"It was sent\" closes the card and records the founder's word", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, seedUnknownSend: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    const card = page.getByRole("region", { name: /couldn.t confirm this sent/i });
    await expect(card).toBeVisible({ timeout: 15000 });
    await card.getByRole("button", { name: /it was sent/i }).click(); // @ctl:SEND.unknown.decide
    await expect(card).toHaveCount(0);
    const rows = await dbQuery<{ status: string; proof_source: string }>(page, "select status, proof_source from sends");
    expect(rows).toEqual([{ status: "sent", proof_source: "owner_confirmed" }]);
    const audit = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = 'send.unknown.decide'");
    expect(audit[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEND.unknown.decide \"Send again\" queues the same row with the same Message-ID", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, seedUnknownSend: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    const card = page.getByRole("region", { name: /couldn.t confirm this sent/i });
    await expect(card).toBeVisible({ timeout: 15000 });
    const before = await dbQuery<{ id: string; message_id: string }>(page, "select id, message_id from sends");
    await card.getByRole("button", { name: /send again/i }).click(); // @ctl:SEND.unknown.decide
    await expect(card).toHaveCount(0);
    const after = await dbQuery<{ id: string; message_id: string; status: string }>(page, "select id, message_id, status from sends");
    expect(after).toEqual([{ id: before[0].id, message_id: before[0].message_id, status: "queued" }]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:WATCHER.setup \"Check it works\" sees the watcher's heartbeat", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, watcherHeartbeatMinutesAgo: 2 });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await sending(page).getByText(/set up reply watcher/i).click();
    await expect(sending(page).getByText(/apps script/i).first()).toBeVisible();
    await sending(page).getByRole("button", { name: /check it works/i }).click(); // @ctl:WATCHER.setup
    await expect(sending(page).getByText(/reply watcher running/i)).toBeVisible();
    const audit = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = 'watcher.setup.check'");
    expect(audit[0].n).toBe(1);
    const mb = await dbQuery<{ ran: boolean }>(page, "select watcher_last_run_at is not null as ran from mailboxes");
    expect(mb[0].ran).toBe(true);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:WATCHER.setup with no heartbeat says what to check", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await sending(page).getByText(/set up reply watcher/i).click();
    await sending(page).getByRole("button", { name: /check it works/i }).click(); // @ctl:WATCHER.setup
    await expect(sending(page).getByText(/haven.t seen the reply watcher run/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:CAPTURE.view shows last check, last watcher run and health in words, changing nothing", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, watcherHeartbeatMinutesAgo: 40 });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await expect(sending(page).getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });
    const before = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    const auditBefore = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log");
    const details = sending(page).getByRole("button", { name: /reply check details/i });
    await details.click(); // @ctl:CAPTURE.view
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(sending(page).getByText(/last check/i)).toBeVisible();
    await expect(sending(page).getByText(/reply watcher last ran/i)).toBeVisible();
    await expect(sending(page).getByText(/hasn.t run for/i)).toBeVisible(); // 40 min silent: warning
    const after = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    const auditAfter = await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log");
    expect(after).toEqual(before);
    expect(auditAfter).toEqual(auditBefore);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
