import { test, expect, chromium, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// BP-14 extension in real browsers. www.linkedin.com is routed to a local page (no request leaves
// the machine). extension/fill.js's `fillFocused(text)` is the function the background injects
// with chrome.scripting.executeScript under activeTab; here it runs in the page exactly as it
// would there (its `export` keywords stripped). SEC-39: draft text `<img src=x onerror=...>`
// appears as literal text and no script runs. SEC-38/AT11: with no focused editable box nothing is
// inserted. GC-H1: no click, submit or key event fires. SEC-38 with the real extension loaded runs
// in Chromium only (Safari and Firefox keep copy-and-open).

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const EXT = path.join(ROOT, "extension");
const fillSource = () => readFileSync(path.join(EXT, "fill.js"), "utf8").replace(/^export\s+/gm, "");
const XSS = `<img src=x onerror="window.__xss = 1">Hi Dana`;

async function linkedinPage(page: Page, body: string) {
  await page.route("https://www.linkedin.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body>${body}</body></html>` }));
  await page.goto("https://www.linkedin.com/messaging/thread/stub/");
  await page.addScriptTag({ content: `${fillSource()}\nwindow.__fill = fillFocused;` });
  await page.evaluate(() => {
    const w = window as unknown as { __events: string[] };
    w.__events = [];
    for (const t of ["click", "submit", "keydown", "keypress", "keyup", "mousedown", "pointerdown"]) document.addEventListener(t, () => w.__events.push(t), true);
  });
}
const fill = (page: Page, text: string) => page.evaluate((t) => (window as unknown as { __fill(t: string): { inserted: boolean; reason?: string } }).__fill(t), text);
const events = (page: Page) => page.evaluate(() => (window as unknown as { __events: string[] }).__events);

test.describe("extension fill in the focused box (BP-14)", () => {
  test("SEC-39 a focused contenteditable gets the literal text, trailing newlines stripped; no script runs, no element is created", async ({ page }) => {
    await linkedinPage(page, `<div id="box" contenteditable="true" role="textbox" aria-label="Write a message"></div><button id="send">Send</button>`);
    await page.locator("#box").focus();
    const r = await fill(page, `${XSS}\n\n`);
    expect(r.inserted).toBe(true);
    await expect(page.locator("#box")).toHaveText(XSS);
    expect(await page.locator("#box img").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(await events(page)).toEqual([]);
  });

  test("a focused textarea gets the text too", async ({ page }) => {
    await linkedinPage(page, `<textarea id="box" aria-label="Write a message"></textarea>`);
    await page.locator("#box").focus();
    expect((await fill(page, "Hi Dana\n")).inserted).toBe(true);
    await expect(page.locator("#box")).toHaveValue("Hi Dana");
    expect(await events(page)).toEqual([]);
  });

  test("SEC-38 with no focused editable box nothing is inserted and the reason is not_focused", async ({ page }) => {
    await linkedinPage(page, `<div id="box" contenteditable="true"></div><a id="link" href="#x">profile</a>`);
    await page.locator("#link").focus();
    const r = await fill(page, "Hi Dana");
    expect(r).toEqual({ inserted: false, reason: "not_focused" });
    await expect(page.locator("#box")).toHaveText("");
    expect(await events(page)).toEqual([]);
  });

  test("outside www.linkedin.com nothing is inserted", async ({ page }) => {
    await page.setContent(`<div id="box" contenteditable="true"></div>`);
    await page.addScriptTag({ content: `${fillSource()}\nwindow.__fill = fillFocused;` });
    await page.locator("#box").focus();
    expect((await fill(page, "Hi Dana")).inserted).toBe(false);
    await expect(page.locator("#box")).toHaveText("");
  });
});

test.describe("the real extension loaded (BP-14, Chromium only)", () => {
  test("SEC-38 another origin cannot reach the extension; the app's origin can hand over one pending message", async ({ browserName }) => {
    if (browserName !== "chromium") {
      // Firefox and WebKit load no Chrome extension; the manifest test (SEC-37) covers them.
      expect(JSON.parse(readFileSync(path.join(EXT, "manifest.json"), "utf8")).manifest_version).toBe(3);
      return;
    }
    const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), `gtm-ext-${process.pid}`), {
      channel: "chromium",
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    try {
      const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
      const extId = new URL(sw.url()).host;
      await ctx.route("https://evil.example/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>other origin</p>" }));
      const evil = await ctx.newPage();
      await evil.goto("https://evil.example/");
      const reach = await evil.evaluate(async (id) => {
        const c = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: (id: string, m: unknown) => Promise<unknown> } } }).chrome;
        if (!c?.runtime?.sendMessage) return "no-api";
        try {
          await c.runtime.sendMessage(id, { type: "pending", stepId: "x", text: "evil", cap: 15, todayCount: 0 });
          return "sent";
        } catch {
          return "refused";
        }
      }, extId);
      expect(["no-api", "refused"]).toContain(reach);
      const stored = await sw.evaluate(async () => JSON.stringify(await (globalThis as unknown as { chrome: { storage: { local: { get(k: null): Promise<unknown> } } } }).chrome.storage.local.get(null)));
      expect(stored).not.toContain("evil");

      const app = await ctx.newPage();
      await app.goto("http://localhost:4319/");
      const ok = await app.evaluate(async (id) => {
        const c = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: (id: string, m: unknown) => Promise<unknown> } } }).chrome;
        if (!c?.runtime?.sendMessage) return "no-api";
        await c.runtime.sendMessage(id, { type: "pending", stepId: "s1", text: "Hi Dana", cap: 15, todayCount: 0 });
        return "sent";
      }, extId);
      expect(ok).toBe("sent");
      const after = await sw.evaluate(async () => JSON.stringify(await (globalThis as unknown as { chrome: { storage: { local: { get(k: null): Promise<unknown> } } } }).chrome.storage.local.get(null)));
      expect(after).toContain("Hi Dana");
    } finally {
      await ctx.close();
    }
  });
});
