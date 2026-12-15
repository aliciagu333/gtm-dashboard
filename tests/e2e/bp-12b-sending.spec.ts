import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, withoutAxeFontFetch, scanAxe, type E2EConfig } from "./_support";

// BP-12b tests-first (tests-ahead draft, D461): pause, resume, the mailbox pause, the pause from a
// device without the sending lock, Undo on the send confirmation, "What sends next" and the
// operator's kill switch banner. Every control asserts the screen AND the browser database (BR-2).
// Controls: SEND.pause.workspace, SEND.resume.workspace, SEND.pause.mailbox, SEND.pause.crossdevice,
// SEND.undo, SEND.next.view, KILL.operator (the banner element carries the id; it is not a button).
//
// E2E config the app must honour (never in production; the shapes mirror tests/support/outreach.ts):
//   setup: "complete"                                  (BP-04b) setup finished
//   gmailConnected: true                               (BP-03e) the founder's Gmail mailbox is connected
//   legalIdentity: true                                (BP-11) a complete legal identity
//   outreach: Array<{ people?, steps?, approve? }>     accounts with approved sequences
//   sending: "here" | { holder: string }               this device holds the sending lock, or another named device does
//   scheduled: number                                  that many steps scheduled from now, 6 minutes apart
//   paused: "owner" | "health"                         the workspace starts paused for that reason
//   confirmation: true                                 open on the send confirmation of the first approved sequence
//   drive: "down"                                      the in-browser Drive fake is unreachable
//   operatorStatus: "off"                              (BP-09b) status.json says sending is off
type Cfg = E2EConfig & {
  setup?: "complete";
  gmailConnected?: boolean;
  legalIdentity?: boolean;
  outreach?: Array<{ people?: Array<{ email?: string; timeZone?: string }>; steps?: Array<{ dayOffset?: number }>; approve?: boolean }>;
  sending?: "here" | { holder: string };
  scheduled?: number;
  paused?: "owner" | "health";
  confirmation?: boolean;
  drive?: "down";
  operatorStatus?: "off";
};
const go = (page: Page, path: string, cfg: Cfg) => gotoApp(page, path, cfg as E2EConfig);
const base: Cfg = {
  autoSignedIn: true,
  setup: "complete",
  gmailConnected: true,
  legalIdentity: true,
  sending: "here",
  outreach: [{ people: [{ email: "dana@example.com", timeZone: "America/Los_Angeles" }], approve: true }],
  scheduled: 3,
};
const auditN = async (page: Page, action: string) =>
  (await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = $1", [action]))[0].n;
const pausedAt = async (page: Page) => (await dbQuery<{ p: string | null }>(page, "select paused_at as p from workspaces"))[0].p;

test.describe("Pause and resume (BP-12b, F-S4-10)", () => {
  test("@ctl:SEND.pause.workspace Pause sending shows Sending paused, blocks scheduled steps and writes an audit row", async ({ page, browserName }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.pause.workspace | \"Pause sending\" | Owner | Sending active | Confirms | Blockers \"Sending paused\"; status strip shows Paused | workspaces.paused_at; scheduled steps blocked; audit row"
    const clean = await go(page, "/", base);
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.pause.workspace']").click(); // @ctl:SEND.pause.workspace
    await page.getByRole("dialog").getByRole("button", { name: /pause sending/i }).click();
    await expect(page.getByText("Sending paused").first()).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /paused/i }).first()).toBeVisible();
    expect(await pausedAt(page)).not.toBeNull();
    const n = await dbQuery<{ n: number }>(page, "select count(*)::int as n from sequence_steps where status = 'scheduled'");
    expect(n[0].n).toBe(0);
    expect(await auditN(page, "send.pause")).toBe(1);
    expect((await scanAxe(page, browserName)).violations /* D664: Firefox scans a static copy */).toEqual([]);
    // D465: axe's own Google Fonts fetch is a connect-src CSP log, not the app's (D193/D368).
    expect(withoutAxeFontFetch(clean.errors), clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEND.resume.workspace Resume sending clears the pause and shows the next send time", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.resume.workspace | \"Resume sending\" | Owner | Paused by a person | Presses it | Sending resumes; next send time shown | paused_at cleared; audit row"
    await go(page, "/", { ...base, paused: "owner" });
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.resume.workspace']").click(); // @ctl:SEND.resume.workspace
    await expect(page.getByText(/next send \d{1,2}:\d{2}/i).first()).toBeVisible();
    expect(await pausedAt(page)).toBeNull();
    expect(await auditN(page, "send.resume")).toBe(1);
  });

  test("@ctl:SEND.resume.workspace a health pause cannot be resumed here: the checklist reason shows", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Health pause: \"Only {Owner} can resume, after the checklist\""
    await go(page, "/", { ...base, paused: "health" });
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.resume.workspace']").click(); // @ctl:SEND.resume.workspace
    await expect(page.getByText(/can resume, after the checklist/i)).toBeVisible();
    expect(await pausedAt(page)).not.toBeNull();
    expect(await auditN(page, "send.resume")).toBe(0);
  });

  test("@ctl:SEND.pause.mailbox Pause this mailbox in Settings → Sending marks the mailbox Paused", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.pause.mailbox | \"Pause this mailbox\" | Owner | Settings → Sending | Confirms | Mailbox Paused | mailboxes.paused_reason; audit row"
    await go(page, "/settings", base);
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.pause.mailbox']").click(); // @ctl:SEND.pause.mailbox
    await page.getByRole("dialog").getByRole("button", { name: /pause/i }).click();
    await expect(page.getByText(/paused/i).first()).toBeVisible();
    const m = await dbQuery<{ r: string }>(page, "select paused_reason as r from mailboxes");
    expect(m[0].r).toBe("owner");
    expect(await auditN(page, "send.pause")).toBe(1);
  });

  test("@ctl:SEND.pause.crossdevice on a device without the sending lock, Pause says the sender confirms within a minute", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.pause.crossdevice | \"Pause sending\" pressed on a device without the sending lock | Owner | Another device is sending | Confirms | \"Paused — {device} confirms within a minute\", then Paused"
    await go(page, "/", { ...base, sending: { holder: "Office desktop" } });
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.pause.crossdevice']").click(); // @ctl:SEND.pause.crossdevice
    await page.getByRole("dialog").getByRole("button", { name: /pause sending/i }).click();
    await expect(page.getByText("Paused — Office desktop confirms within a minute")).toBeVisible();
    expect(await auditN(page, "send.pause")).toBe(1);
  });

  test("@ctl:SEND.pause.crossdevice with Drive unreachable, it says to pause on the sending device", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Drive unreachable: \"Couldn't reach Drive — open {device} and pause there\""
    await go(page, "/", { ...base, sending: { holder: "Office desktop" }, drive: "down" });
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.pause.crossdevice']").click(); // @ctl:SEND.pause.crossdevice
    await page.getByRole("dialog").getByRole("button", { name: /pause sending/i }).click();
    await expect(page.getByText("Couldn't reach Drive — open Office desktop and pause there")).toBeVisible();
  });
});

test.describe("Send confirmation and What sends next (BP-12b, F-S4-03)", () => {
  test("@ctl:SEND.undo Undo before the first send puts the account back in the queue", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.undo | \"Undo\" on the send confirmation | Owner | Approved, first send not yet handed off | Presses it | Back in the queue as approved-not-scheduled | Steps unscheduled; audit row"
    await go(page, "/", { ...base, confirmation: true });
    await waitForStorage(page);
    await expect(page.getByText(/today \d+ of \d+/i).first()).toBeVisible();
    await page.locator("[data-contract='SEND.undo']").click(); // @ctl:SEND.undo
    const s = await dbQuery<{ n: number }>(page, "select count(*)::int as n from sequence_steps where status in ('scheduled', 'approved')");
    expect(s[0].n).toBe(0);
    const a = await dbQuery<{ s: string }>(page, "select status as s from accounts");
    expect(a[0].s).toBe("awaiting_owner");
    expect(await auditN(page, "send.undo")).toBe(1);
  });

  test("@ctl:SEND.next.view What sends next lists time, person and mailbox", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "SEND.next.view | \"What sends next\" (status strip link) | Owner | Sending active | Opens it | Next sends with time, person and mailbox; blocked items with reasons | None"
    await go(page, "/", base);
    await waitForStorage(page);
    const before = await auditN(page, "send.pause");
    await page.locator("[data-contract='SEND.next.view']").click(); // @ctl:SEND.next.view
    await expect(page.getByText("dana@example.com").first()).toBeVisible();
    await expect(page.getByText(/\d{1,2}:\d{2}/).first()).toBeVisible();
    const scheduled = await dbQuery<{ n: number }>(page, "select count(*)::int as n from sequence_steps where status = 'scheduled'");
    expect(scheduled[0].n).toBeGreaterThan(0);
    expect(await auditN(page, "send.pause")).toBe(before);
  });

  test("@ctl:SEND.next.view nothing scheduled shows the empty state", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Nothing scheduled: empty state"
    await go(page, "/", { ...base, outreach: [], scheduled: 0 });
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.next.view']").click(); // @ctl:SEND.next.view
    await expect(page.getByText(/nothing (is )?scheduled/i).first()).toBeVisible();
  });
});

test.describe("Operator kill switch (BP-12b, GC-I2)", () => {
  test("@ctl:KILL.operator with status.json off, the app shows Sending stopped by the operator and never Sending", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Every open app shows \"Sending stopped by the operator\" at its next session check"
    await go(page, "/", { ...base, operatorStatus: "off" });
    await waitForStorage(page);
    await expect(page.locator("[data-contract='KILL.operator']")).toContainText("Sending stopped by the operator"); // @ctl:KILL.operator
    const sends = await dbQuery<{ n: number }>(page, "select count(*)::int as n from sends");
    expect(sends[0].n).toBe(0);
  });
});

test.describe("Times in the recipient's zone (UI-33)", () => {
  test.use({ timezoneId: "Asia/Tokyo" });
  test("@ctl:SEND.next.view a browser in Tokyo shows the Los Angeles recipient's time with its zone, and no hydration error", async ({ page }) => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "day boundaries and \"3 clean days\" in the mailbox's IANA zone"
    const clean = await go(page, "/", base);
    await waitForStorage(page);
    await page.locator("[data-contract='SEND.next.view']").click(); // @ctl:SEND.next.view
    await expect(page.getByText(/los angeles|pacific|PT\b/i).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
