// BP-13b drill suite on real browser engines (CC-35): every drill runs on Chromium, WebKit
// (Safari's engine) and Firefox against the static build with the in-browser fakes, and checks
// both what the founder sees and what is in the database (and what fake Gmail received).
import { test, expect } from "@playwright/test";
import {
  openDrill,
  drill,
  rows,
  purgeAndReopen,
  tableCounts,
  expectPlain,
  DAY,
  HOUR,
  DANA,
  LEE,
} from "./_support";

const HOLD_TEXT = "Checking for replies since your backup — sending resumes when done";
const COUNTED = ["sends", "settings_local", "audit_log"];

test.describe("BP-13b data-safety drills", () => {
  // D218: each drill opens the database from empty two or three times (new context, purge,
  // restore) and some wait for the post-restore re-check; 30 s is the budget for one open.
  // Same precedent as D358/D387; no step or assertion changed.
  test.beforeEach(() => test.slow());

  test("@drill:1 Safari purge after 7 days restores from Drive, counts match, sending held until verified", async ({ page }) => {
    await openDrill(page);
    const q = await drill<{ sendId: string }>(page, "queue", DANA, "bdrill1");
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    const before = await tableCounts(page, COUNTED);
    await drill(page, "advance", 7 * DAY);
    await drill(page, "gmail.failNext", "messages.list", { status: 503 }, 2);
    await purgeAndReopen(page);
    await expect(page.getByText(/Restored from backup/)).toBeVisible();
    await expect(page.getByText(HOLD_TEXT)).toBeVisible();
    expect(await tableCounts(page, COUNTED)).toEqual(before);
    expect((await drill<{ result: string }>(page, "trySend", q.sendId)).result).toBe("gate_refused");
    expect(await drill<number>(page, "gmail.sendCount")).toBe(0);
  });

  test("@drill:2 a stale backup from another device never overwrites newer data here; a comparison is offered", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const a = await ctxA.newPage();
    await openDrill(a);
    await drill(a, "queue", DANA, "bdrill2a");
    expect((await drill<{ ok: boolean }>(a, "backupNow")).ok).toBe(true);
    await drill(a, "queue", LEE, "bdrill2b");
    const aSends = await rows(a, "select id from sends order by id");
    // Device B: the newest backup is written from an older version than A holds.
    await openDrill(a, "/", { drillNewestBackupFromDevice: "phone", drillNewestBackupBehindBy: 1 });
    await expect(a.getByRole("button", { name: /Compare/i })).toBeVisible();
    expect(await rows(a, "select id from sends order by id")).toEqual(aSends);
    await ctxA.close();
  });

  test("@drill:3 a truncated newest backup: the previous verified one is restored and the header shows the problem", async ({ page }) => {
    await openDrill(page);
    await drill(page, "queue", DANA, "bdrill3a");
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    const atFirst = await tableCounts(page, ["sends"]);
    await drill(page, "suppress", LEE, "dnc_manual");
    await drill(page, "queue", DANA, "bdrill3b");
    await drill(page, "advance", HOUR);
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    await drill(page, "drive.truncateNewestBackup");
    await purgeAndReopen(page);
    await expect(page.getByText(/Restored from backup/)).toBeVisible();
    const problem = await page.getByTestId("backup-problem").textContent();
    await expectPlain(problem);
    expect(await tableCounts(page, ["sends"])).toEqual(atFirst);
  });

  test("@drill:4 a tab closed mid-upload: on reopen the backup restarts, verifies, and sending waits until it does", async ({ page }) => {
    await openDrill(page);
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    const q = await drill<{ sendId: string }>(page, "queue", DANA, "bdrill4");
    const files = await drill<number>(page, "drive.backupCount");
    await drill(page, "drive.interruptNextUpload");
    await drill(page, "backupNow").catch(() => undefined); // the tab closes during the upload
    await openDrill(page);
    await expect.poll(() => drill<number>(page, "drive.backupCount"), { timeout: 15_000 }).toBe(files + 1);
    await expect(page.getByTestId("backup-chip")).toContainText(/Backed up/);
    expect((await drill<{ result: string; code?: string }>(page, "trySend", q.sendId)).code ?? "").not.toMatch(/backup/i);
  });

  test("@drill:5 Drive full: the header shows the fix, sending blocks after 24 h, freeing space clears it", async ({ page }) => {
    await openDrill(page);
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    const q = await drill<{ sendId: string }>(page, "queue", DANA, "bdrill5");
    await drill(page, "drive.setFull", true);
    const fail = await drill<{ ok: boolean; code?: string }>(page, "backupNow");
    expect(fail).toMatchObject({ ok: false, code: "quota_full" });
    await expect(page.getByTestId("backup-chip")).toContainText("Not backed up");
    await expectPlain(await page.getByTestId("backup-problem").textContent());
    await drill(page, "advance", 24 * HOUR + 60_000);
    expect((await drill<{ code?: string }>(page, "trySend", q.sendId)).code ?? "").toMatch(/backup/i);
    await drill(page, "drive.setFull", false);
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    expect((await drill<{ code?: string }>(page, "trySend", q.sendId)).code ?? "").not.toMatch(/backup/i);
  });

  test("@drill:6 device storage full: the write fails cleanly, nothing partial, a plain message", async ({ page }) => {
    await openDrill(page, "/data");
    const before = await tableCounts(page, COUNTED);
    await drill(page, "fillDeviceQuota");
    await page.getByRole("button", { name: "Back up now" }).click();
    await drill(page, "queue", DANA, "bdrill6").catch(() => undefined);
    // D484: Next.js keeps its own empty route announcer (role="alert") on every page; this is the app's.
    const alert = page.getByRole("alert").filter({ hasText: /\S/ });
    await expect(alert).toBeVisible();
    await expectPlain(await alert.textContent());
    expect(await tableCounts(page, COUNTED)).toEqual(before);
  });

  test("@drill:7 a STOP after the newest backup is re-applied before any send; the manual suppression is merged", async ({ page }) => {
    await openDrill(page);
    const first = await drill<{ sendId: string; messageId: string }>(page, "queue", DANA, "bdrill7a");
    expect((await drill<{ result: string }>(page, "processSend", first.sendId)).result).toBe("sent");
    const follow = await drill<{ sendId: string }>(page, "queue", DANA, "bdrill7b");
    const lee = await drill<{ sendId: string }>(page, "queue", LEE, "bdrill7c");
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    await drill(page, "advance", HOUR);
    await drill(page, "gmail.deliverReply", DANA, first.messageId, "STOP");
    await drill(page, "suppress", LEE, "dnc_manual");
    await drill(page, "gmail.failNext", "messages.list", { status: 503 }, 1);
    await purgeAndReopen(page);
    await expect(page.getByText(HOLD_TEXT)).toBeVisible();
    expect((await drill<{ result: string }>(page, "trySend", follow.sendId)).result).toBe("gate_refused");
    await expect(page.getByText(HOLD_TEXT)).toBeHidden({ timeout: 15_000 });
    expect((await drill<{ result: string }>(page, "trySend", follow.sendId)).result).not.toBe("sent");
    expect((await drill<{ result: string }>(page, "trySend", lee.sendId)).result).not.toBe("sent");
    expect(await drill<number>(page, "gmail.sentTo", DANA)).toBe(1);
    expect(await drill<number>(page, "gmail.sentTo", LEE)).toBe(0);
  });

  test("@drill:8 a crash mid-send (Gmail took it, the tab died) ends with exactly one email", async ({ page }) => {
    await openDrill(page);
    const q = await drill<{ sendId: string; messageId: string }>(page, "queue", DANA, "bdrill8");
    await drill(page, "gmail.failNext", "messages.send", { kind: "accept_then_throw" }, 1);
    await drill(page, "processSend", q.sendId).catch(() => undefined);
    await openDrill(page); // reopen after the crash
    await drill(page, "advance", 11 * 60_000);
    await drill(page, "processSend", q.sendId).catch(() => undefined);
    await expect.poll(() => drill<number>(page, "gmail.sentWithMessageId", q.messageId)).toBe(1);
    expect(await drill<number>(page, "gmail.sendCount")).toBe(1);
    const status = (await rows(page, "select status from sends where id = $1", [q.sendId]))[0].status;
    expect(["sent", "send_unknown"]).toContain(status);
  });

  test("@drill:9 Google disables our sign-in client: sending, reply checks and backups pause with a plain message; data stays readable", async ({ page }) => {
    await openDrill(page);
    await drill(page, "queue", DANA, "bdrill9");
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    const before = await tableCounts(page, COUNTED);
    await drill(page, "disableGoogleClient");
    await openDrill(page);
    const banner = page.getByTestId("google-paused");
    await expect(banner).toBeVisible();
    await expectPlain(await banner.textContent());
    await expect(banner).toContainText(/Google/);
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(false);
    expect(await drill<number>(page, "gmail.sendCount")).toBe(0);
    expect(await tableCounts(page, COUNTED)).toEqual(before);
  });

  test("@drill:10 two devices and two tabs due to send the same step: one email", async ({ browser }) => {
    const ctx = await browser.newContext();
    const tab1 = await ctx.newPage();
    await openDrill(tab1);
    const q = await drill<{ sendId: string; messageId: string }>(tab1, "queue", DANA, "bdrill10");
    const tab2 = await ctx.newPage();
    await openDrill(tab2);
    // Two tabs of this device, and a second device (a copy of this database restored from Drive,
    // run by the bridge on the same fake Drive and Gmail) all try the same step at once.
    await Promise.all([
      drill(tab1, "processSend", q.sendId).catch(() => undefined),
      drill(tab2, "processSend", q.sendId).catch(() => undefined),
      drill(tab1, "secondDevice.processSend", "phone", q.sendId).catch(() => undefined),
    ]);
    await expect.poll(() => drill<number>(tab1, "gmail.sentWithMessageId", q.messageId)).toBe(1);
    expect(await drill<number>(tab1, "gmail.sendCount")).toBe(1);
    await ctx.close();
  });
});
