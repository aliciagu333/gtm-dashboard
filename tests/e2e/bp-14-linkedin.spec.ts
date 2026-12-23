import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import * as support from "./_support";

// dbQuery is BP-03e's e2e helper (reads the in-browser database). Taken from the namespace so this
// spec still lists before BP-03e merges; a builder replaces it with a named import.
const { gotoApp, waitForStorage, waitForToday } = support;
const dbQuery = (support as unknown as { dbQuery: <T = Record<string, unknown>>(page: Page, sql: string, params?: unknown[]) => Promise<T[]> }).dbQuery;

// BP-14: "LinkedIn to send" (SCREENS_SPEC §3b), its Needs-you cell, copy-and-open with its
// fallbacks, Mark sent, They replied, the assisted-paste notice and Settings → LinkedIn daily limit.
// The e2e config `seedLinkedIn` asks the in-browser fakes to seed an approved account with LinkedIn
// steps (statuses in order, all due today, one person "Dana Reyes" unless `people` is set); `fakeExtension`
// stands in for the Chromium extension (the real one is loaded in bp-14-extension.spec.ts).
// Every contract row asserts the screen and the database (BR-2). No request ever reaches LinkedIn:
// linkedin.com is routed to a local stub and the GC-H1 recorder fails on anything but the
// founder-requested profile tab.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Seed = { statuses?: string[]; people?: number; noProfileUrl?: boolean; pause?: "owner" | "kill"; noticeAccepted?: boolean; pastesToday?: number };
type Cfg = typeof signedIn & { seedLinkedIn?: Seed; fakeExtension?: { installed: boolean; paste?: "inserted" | "not_focused" } };
const PROFILE = /^https:\/\/www\.linkedin\.com\/in\/[a-z0-9-]+\/$/;
const LI_HOST = /(^|\.)(linkedin\.com|licdn\.com|lnkd\.in)$/i;

async function stubLinkedIn(context: BrowserContext) {
  await context.route(/https:\/\/([a-z0-9-]+\.)*(linkedin\.com|licdn\.com|lnkd\.in)\//, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title><p>LinkedIn stub (no network)</p>" }),
  );
}

/** Records clipboard writes and window.open calls in order; optionally denies or blocks them. */
async function instrument(page: Page, opts: { clipboard?: "ok" | "denied"; popup?: "ok" | "blocked" | "real" } = {}) {
  await page.addInitScript((o) => {
    const w = window as unknown as { __li: Array<{ kind: string; args: unknown[] }> };
    w.__li = [];
    const clip = {
      writeText: (t: string) => {
        if (o.clipboard === "denied") return Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
        w.__li.push({ kind: "clipboard", args: [t] });
        return Promise.resolve();
      },
    };
    Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => clip });
    const realOpen = window.open.bind(window);
    window.open = ((url?: string | URL, target?: string, features?: string) => {
      w.__li.push({ kind: "open", args: [String(url), target, features] });
      if (o.popup === "blocked") return null;
      if (o.popup === "real") return realOpen(url, target, features);
      return {} as Window;
    }) as typeof window.open;
  }, opts);
}
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __li: Array<{ kind: string; args: unknown[] }> }).__li);

async function openList(page: Page, cfg: Cfg) {
  const clean = await gotoApp(page, "/linkedin", cfg as never);
  await waitForStorage(page);
  return clean;
}

test.describe("LinkedIn to send (BP-14)", () => {
  test("Today's Needs-you cell: 'LinkedIn to send', the number to paste, 'You press Send', Open list", async ({ page }) => {
    const clean = await gotoApp(page, "/", { ...signedIn, seedLinkedIn: { statuses: ["approved", "approved"], people: 2 } } as never);
    await waitForToday(page); // D232
    const cell = page.getByRole("region", { name: /needs you/i }).getByText("LinkedIn to send").locator("..");
    await expect(cell).toContainText("2");
    await expect(cell).toContainText("You press Send");
    await cell.getByRole("link", { name: /open list/i }).click();
    await expect(page).toHaveURL(/\/linkedin/);
    await expect(page.getByText(/0 of 15/)).toBeVisible(); // daily count against the limit
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:LI.copy_open copies before opening the profile, says to press Send, logs copied and moves the step to to_paste", async ({ page }) => {
    await instrument(page);
    const clean = await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] } });
    const btn = page.locator("[data-contract='LI.copy_open']").first();
    await expect(btn).toHaveText("Copy message and open LinkedIn");
    await btn.click(); // @ctl:LI.copy_open
    await expect(page.getByRole("status")).toContainText("Copied. Paste it in the message box and press Send.");
    const ev = await recorded(page);
    expect(ev.map((e) => e.kind)).toEqual(["clipboard", "open"]);
    expect(String(ev[1].args[0])).toMatch(PROFILE);
    expect(ev[1].args.slice(1)).toEqual(["_blank", "noopener"]);
    const acts = await dbQuery<{ action: string; method: string }>(page, "select action, method from linkedin_actions");
    expect(acts).toContainEqual({ action: "copied", method: "copy_open" });
    const steps = await dbQuery<{ status: string }>(page, "select status from sequence_steps where channel = 'linkedin_message'");
    expect(steps.map((s: { status: string }) => s.status)).toEqual(["to_paste"]);
    expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action ilike '%linkedin%'"))[0].n).toBeGreaterThan(0);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("with no profile URL the button reads 'Copy message' and opens nothing", async ({ page }) => {
    await instrument(page);
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"], noProfileUrl: true } });
    const btn = page.locator("[data-contract='LI.copy_open']").first();
    await expect(btn).toHaveText("Copy message");
    await btn.click();
    // D498: the copy runs after the on-click canCopy re-check, so wait for it before reading the record.
    await expect.poll(async () => (await recorded(page)).length).toBeGreaterThan(0);
    expect((await recorded(page)).map((e) => e.kind)).toEqual(["clipboard"]);
  });

  test("UI-57 UI-14 clipboard denied: the founder is told, the text is shown with separate Copy and Open profile buttons", async ({ page }) => {
    await instrument(page, { clipboard: "denied" });
    const clean = await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] } });
    await page.locator("[data-contract='LI.copy_open']").first().click();
    const live = page.getByRole("alert").or(page.getByRole("status"));
    await expect(live.filter({ hasText: /copy/i })).toBeVisible();
    await expect(page.getByRole("textbox", { name: /message/i })).toHaveValue(/Hi /);
    await expect(page.getByRole("button", { name: /^copy$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /open profile/i })).toBeVisible();
    expect((await recorded(page)).filter((e) => e.kind === "open")).toEqual([]);
    expect(await dbQuery(page, "select * from linkedin_actions where action = 'copied'")).toEqual([]);
    expect(clean.errors.filter((e) => !/NotAllowedError/.test(e)), clean.errors.join("\n")).toEqual([]);
  });

  test("UI-57 pop-up blocked: the founder is told the tab did not open and gets Open profile", async ({ page }) => {
    await instrument(page, { popup: "blocked" });
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] } });
    await page.locator("[data-contract='LI.copy_open']").first().click();
    await expect(page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /pop-up|blocked|didn.t open/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /open profile/i })).toBeVisible();
  });

  test("GC-J2 a pause or the kill switch hides the button and shows the reason; nothing changes", async ({ page }) => {
    for (const pause of ["owner", "kill"] as const) {
      await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"], pause } });
      await expect(page.getByText("Dana Reyes").first()).toBeVisible();
      await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(0);
      await expect(page.getByText(/paused|stopped|switched off/i).first()).toBeVisible();
      expect(await dbQuery(page, "select * from linkedin_actions")).toEqual([]);
    }
  });

  test("GC-J2 an opt-out while the list is open: Copy from the stale tab is refused, and the item is gone on reload", async ({ page, context }) => {
    await instrument(page);
    const cfg: Cfg = { ...signedIn, seedLinkedIn: { statuses: ["marked_sent", "approved"] } };
    await openList(page, cfg);
    await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(1);
    // A second tab: the founder pastes the person's reply asking to be removed.
    const other = await context.newPage();
    await gotoApp(other, "/linkedin", cfg as never);
    await waitForStorage(other);
    await other.locator("[data-contract='LI.they_replied']").first().click();
    await other.getByRole("textbox", { name: /reply/i }).fill("please remove me from your list");
    await other.getByRole("button", { name: /save|add reply/i }).click();
    await expect.poll(async () => (await dbQuery<{ n: number }>(other, "select count(*)::int as n from suppression_global"))[0].n).toBe(1);
    // Stale tab: the button may still be there for a moment; if pressed, it is refused.
    const stale = page.locator("[data-contract='LI.copy_open']");
    if (await stale.count()) {
      await stale.first().click();
      await expect(page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /opted out|can't|cannot|refused/i })).toBeVisible();
    }
    expect(await dbQuery(page, "select * from linkedin_actions where action = 'copied'")).toEqual([]);
    expect((await recorded(page)).filter((e) => e.kind === "clipboard")).toEqual([]);
    await page.reload();
    await waitForStorage(page);
    await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(0);
    const st = await dbQuery<{ status: string }>(page, "select status from sequence_steps order by step_no");
    expect(st.map((s: { status: string }) => s.status)).toEqual(["marked_sent", "cancelled"]);
  });

  test("@ctl:LI.mark_sent the row leaves the list with Undo; the step is marked_sent, logged, and the account moves to in_sequence once", async ({ page }) => {
    await instrument(page);
    const clean = await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] } });
    await page.locator("[data-contract='LI.copy_open']").first().click();
    expect((await dbQuery<{ status: string }>(page, "select status from accounts"))[0].status).toBe("approved");
    await page.locator("[data-contract='LI.mark_sent']").first().click(); // @ctl:LI.mark_sent
    await expect(page.locator("[data-contract='LI.mark_sent']")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^undo$/i })).toBeVisible();
    const steps = await dbQuery<{ status: string }>(page, "select status from sequence_steps where channel = 'linkedin_message'");
    expect(steps.map((s: { status: string }) => s.status)).toEqual(["marked_sent"]);
    const acts = await dbQuery<{ action: string }>(page, "select action from linkedin_actions order by created_at");
    expect(acts.map((a: { action: string }) => a.action)).toEqual(["copied", "marked_sent"]);
    expect((await dbQuery<{ status: string }>(page, "select status from accounts"))[0].status).toBe("in_sequence");
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:LI.they_replied the pasted reply shows as a reply card; a founder-input reply row is stored and the account's steps stop", async ({ page }) => {
    const clean = await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["marked_sent", "approved"] } });
    await page.locator("[data-contract='LI.they_replied']").first().click(); // @ctl:LI.they_replied
    await page.getByRole("textbox", { name: /reply/i }).fill("Thanks Avery, Tuesday works.");
    await page.getByRole("button", { name: /save|add reply/i }).click();
    await expect(page.getByText("Thanks Avery, Tuesday works.")).toBeVisible();
    const replies = await dbQuery<{ source: string }>(page, "select source from replies");
    expect(replies).toEqual([{ source: "founder_input" }]);
    const st = await dbQuery<{ status: string }>(page, "select status from sequence_steps where status not in ('marked_sent')");
    for (const s of st as Array<{ status: string }>) expect(s.status).toMatch(/^(cancelled|blocked)$/);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Assisted paste (BP-14, flow (b))", () => {
  test("@ctl:LI.assist.enable not installed shows install steps; declining changes nothing; accepting turns the button into Paste for me", async ({ page, browserName }) => {
    const clean = await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] }, fakeExtension: { installed: false } });
    if (browserName !== "chromium") {
      // Safari and Firefox keep copy-and-open: no assisted paste is offered at all.
      await expect(page.locator("[data-contract='LI.assist.enable']")).toHaveCount(0);
      await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(1);
      return;
    }
    await page.locator("[data-contract='LI.assist.enable']").click();
    await expect(page.getByText(/load unpacked/i)).toBeVisible(); // install guide, no Web Store
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"] }, fakeExtension: { installed: true } });
    await page.locator("[data-contract='LI.assist.enable']").click();
    const dialog = page.getByRole("dialog", { name: "Turn on assisted paste?" });
    await expect(dialog).toContainText("Using this helper could get your LinkedIn account restricted, and we can't prevent that.");
    await dialog.getByRole("button", { name: "Keep it off" }).click();
    expect((await dbQuery<{ at: unknown }>(page, "select li_notice_accepted_at as at from user_settings"))[0].at).toBeNull();
    await page.locator("[data-contract='LI.assist.enable']").click(); // @ctl:LI.assist.enable
    await expect(dialog.getByRole("button", { name: "Turn on" })).toBeDisabled();
    await dialog.getByRole("checkbox", { name: "I understand the risk to my LinkedIn account." }).check();
    await dialog.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByRole("button", { name: "Paste for me" })).toBeVisible();
    await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(1); // copy-and-open always available
    const us = await dbQuery<{ at: unknown; v: unknown }>(page, "select li_notice_accepted_at as at, li_notice_version as v from user_settings");
    expect(us[0].at).not.toBeNull();
    expect(us[0].v).not.toBeNull();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:LI.assist.paste the extension's paste shows 'Pasted — press Send, then Mark sent' and logs pasted, method extension", async ({ page, browserName }) => {
    const cfg: Cfg = { ...signedIn, seedLinkedIn: { statuses: ["approved"], noticeAccepted: true }, fakeExtension: { installed: true, paste: "inserted" } };
    const clean = await openList(page, cfg);
    if (browserName !== "chromium") {
      await expect(page.locator("[data-contract='LI.assist.paste']")).toHaveCount(0);
      expect(await dbQuery(page, "select * from linkedin_actions where action = 'pasted'")).toEqual([]);
      return;
    }
    await page.locator("[data-contract='LI.assist.paste']").first().click(); // @ctl:LI.assist.paste
    await expect(page.getByText(/Ready: open LinkedIn and press the icon/)).toBeVisible();
    await expect(page.getByText("Pasted — press Send, then Mark sent")).toBeVisible();
    const acts = await dbQuery<{ action: string; method: string; daily_count: number }>(page, "select action, method, daily_count from linkedin_actions where action = 'pasted'");
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ method: "extension" });
    expect(Number(acts[0].daily_count)).toBe(1);
    await expect(page.getByText(/1 of 15/)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("LI.assist.paste box not focused: nothing is logged as pasted", async ({ page }) => {
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"], noticeAccepted: true }, fakeExtension: { installed: true, paste: "not_focused" } });
    const paste = page.locator("[data-contract='LI.assist.paste']");
    if (await paste.count()) await paste.first().click();
    await expect(page.getByText("Pasted — press Send, then Mark sent")).toHaveCount(0);
    expect(await dbQuery(page, "select * from linkedin_actions where action = 'pasted'")).toEqual([]);
  });

  test("GC-H2 paste #16 with the default cap: only copy-and-open is offered", async ({ page }) => {
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved"], noticeAccepted: true, pastesToday: 15 }, fakeExtension: { installed: true, paste: "inserted" } });
    await expect(page.locator("[data-contract='LI.assist.paste']")).toHaveCount(0);
    await expect(page.locator("[data-contract='LI.copy_open']")).toHaveCount(1);
    await expect(page.getByText(/15 of 15/)).toBeVisible();
  });
});

test.describe("Settings → LinkedIn (BP-14)", () => {
  test("@ctl:LI.cap.set saves a daily limit in 0–30 and refuses one out of range", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", signedIn as never);
    await waitForStorage(page);
    const field = page.getByLabel(/LinkedIn daily limit/i);
    await field.fill("20");
    await page.locator("[data-contract='LI.cap.set']").click(); // @ctl:LI.cap.set
    await expect(field).toHaveValue("20");
    await expect.poll(async () => Number((await dbQuery<{ c: number }>(page, "select li_daily_cap as c from user_settings"))[0].c)).toBe(20);
    const audits = (await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n;
    await field.fill("31");
    await page.locator("[data-contract='LI.cap.set']").click();
    await expect(page.getByText(/0.{1,3}30|between 0 and 30/i).first()).toBeVisible();
    expect(Number((await dbQuery<{ c: number }>(page, "select li_daily_cap as c from user_settings"))[0].c)).toBe(20);
    expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log"))[0].n).toBe(audits);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("GC-H1 network proof (BP-14)", () => {
  test("no fetch, XHR, image or script request goes from the app to LinkedIn; only the founder-requested profile tab opens", async ({ page, context }) => {
    await stubLinkedIn(context);
    const requests: Array<{ url: string; type: string; app: boolean }> = [];
    context.on("request", (r) => {
      const host = new URL(r.url()).hostname;
      if (!LI_HOST.test(host)) return;
      // D498: a navigation that creates a new tab has no frame yet (Playwright throws): it is not the app's.
      let app = false;
      try {
        app = r.frame().page() === page;
      } catch {
        app = false;
      }
      requests.push({ url: r.url(), type: r.resourceType(), app });
    });
    await instrument(page, { popup: "real" });
    await openList(page, { ...signedIn, seedLinkedIn: { statuses: ["approved", "approved"], people: 2 } });
    const popup = context.waitForEvent("page");
    await page.locator("[data-contract='LI.copy_open']").first().click();
    const tab = await popup;
    await tab.waitForLoadState("domcontentloaded");
    await page.locator("[data-contract='LI.mark_sent']").first().click();
    await page.goto("/");
    await waitForStorage(page);
    expect(requests.filter((r) => r.app), JSON.stringify(requests)).toEqual([]);
    expect(requests.map((r) => r.type)).toEqual(["document"]);
    expect(requests[0].url).toMatch(PROFILE);
    // noopener: the profile tab has no handle back to the app.
    expect(await tab.evaluate(() => window.opener)).toBeNull();
  });
});
