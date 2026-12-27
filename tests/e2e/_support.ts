import { type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// The app uses REAL Google sign-in on localhost; it only routes through the in-browser fakes
// when Playwright has set window.__GTM_E2E__ before load (never set in normal use), so the
// step-2 human sign-in check stays real while e2e stays deterministic and offline.
export interface E2EConfig {
  signin?: "success" | "popup_blocked" | "admin_block" | "partial_scopes";
  email?: string;
  name?: string;
  autoSignedIn?: boolean;
  driveQuota?: boolean;
  forceMove?: boolean;
  seedQuestion?: boolean;
  /** BP-03d: seed today's/past AI spend (runs = $0.25 yesterday + $0.40 today; spent_two = $2 today; at_cap = $3 today). */
  seedCost?: "runs" | "spent_two" | "at_cap";
  /** BP-03d: seed a scheduled-job heartbeat that is older than twice its period. */
  seedHeartbeat?: "stale";
  /** BP-03d: how many accounts the test-only bulk-run route requests. */
  bulkAccounts?: number;
  /** BP-03e: the fake Gmail's answer to "Connect Gmail". */
  gmail?: "success" | "partial_scopes" | "admin_block";
  /** BP-03e: start with Gmail already connected (the app runs its first reply check on open). */
  gmailConnected?: boolean;
  /** BP-03e: seed a send Gmail could not confirm, past the 10-minute reconcile window. */
  seedUnknownSend?: boolean;
  /** BP-03e: Gmail connected but this tab has no Gmail access yet (as after a reload). */
  gmailTokenMissing?: boolean;
  /** BP-03e: the connected mailbox starts paused. */
  gmailPaused?: "needs_sign_in" | "admin_blocked" | "scope_missing";
  /** BP-03e: the fake Gmail holds a Reply watcher heartbeat label this many minutes old. */
  watcherHeartbeatMinutesAgo?: number;
}

export interface CleanPage {
  errors: string[];
}

/**
 * axe-core XHR-fetches cross-origin stylesheets to read their rules, which trips connect-src
 * for the Google Fonts sheet tokens.css @imports (Chromium logs it). That request is the test
 * tool's, not the app's; widening connect-src for it would weaken the real policy (D193, D368).
 * Drops only that one report, so every other error still fails the test.
 */
export function withoutAxeFontFetch(errors: string[]): string[] {
  return errors.filter((e) => !(e.includes("fonts.googleapis.com") && e.includes("connect-src")));
}

export async function gotoApp(page: Page, path: string, cfg: E2EConfig = {}): Promise<CleanPage> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      const t = m.text();
      // D254: two Firefox console errors that are not app failures. (1) The Google Fonts file
      // itself failed to download on the CI network (the app keeps working on its fallback font);
      // (2) the same cancelled lazy chunk as D222, reported through the service worker when the
      // test's own reload or navigation cut the request. Any other console error still counts,
      // including a service-worker failure for anything but a /_next/static/chunks/ script.
      if (/downloadable font: download failed .*source: https:\/\/fonts\.gstatic\.com\//.test(t)) return;
      if (/Failed to load .http:\/\/localhost:\d+\/_next\/static\/chunks\/[^/]+\.js.\. A ServiceWorker intercepted the request and encountered an unexpected error/.test(t)) return;
      errors.push(`console.error: ${t}`);
    }
    // D388: Firefox's own "Layout was forced before the page was fully loaded" notice (raised by
    // Playwright's injected script, "debugger eval code") is not a React hydration warning.
    // D276: Firefox's "execution of microtasks on this page was reordered" notice is about its own
    // scheduling (seen on backup screens, where the page unpacks a gzip copy); it says nothing of React.
    // D222: Firefox also reports a lazy chunk whose download the test's own reload cancelled as a
    // "Loading failed for the <script>" warning; the matching requestfailed is filtered below.
    else if (
      m.type() === "warning" &&
      /hydrat|Warning:/i.test(m.text()) &&
      !/Layout was forced before the page was fully loaded/.test(m.text()) &&
      !/The execution of microtasks on this page was reordered to avoid unsafe execution/.test(m.text()) &&
      !/Loading failed for the <script> with source .http:\/\/localhost:\d+\/_next\/static\/chunks\//.test(m.text())
    )
      errors.push(`hydration: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    const u = r.url();
    // D222: a lazy JS chunk whose download the test's own reload/navigation cancelled is not an
    // app failure (Chromium ERR_ABORTED, WebKit "cancelled", Firefox NS_BINDING_ABORTED); any
    // other failure of a localhost request still counts.
    const cancelled = /ERR_ABORTED|cancel|NS_BINDING_ABORTED/i.test(r.failure()?.errorText ?? "");
    if (cancelled && /\/_next\/static\/chunks\/[^/]+\.js$/.test(u)) return;
    if (u.startsWith("http://localhost")) errors.push(`requestfailed: ${u}`);
  });
  await page.addInitScript((c) => {
    (window as unknown as { __GTM_E2E__: unknown }).__GTM_E2E__ = c;
  }, cfg as unknown as Record<string, unknown>);
  // BP-30 (D630): the test-only fixture vendor, injected by the test and never bundled; it mirrors
  // tests/support/vendor.ts (keys built with join so no key string sits in the source).
  if ((cfg as { fixtureVendor?: boolean }).fixtureVendor) {
    await page.addInitScript(() => {
      const good = ["fx", "good", "key"].join("-");
      (window as unknown as { __GTM_E2E_VENDORS__: unknown }).__GTM_E2E_VENDORS__ = [
        {
          id: "fixture",
          name: "Fixture Data Co",
          noLinkedInStatement: "No data we return is derived from LinkedIn.",
          freeTierNoCard: true,
          costPerAccountUsd: 0.01,
          async enrich(key: string, domain: string) {
            if (key !== good) return { ok: false, status: 401 };
            return { ok: true, status: 200, fields: { employees: 42, hq_city: "Austin", source_url: `https://fixture-data.example.com/c/${domain}` } };
          },
        },
      ];
    });
  }
  await page.goto(path);
  await page.waitForSelector("body[data-hydrated='true']", { timeout: 15000 }).catch(() => {});
  return { errors };
}

/**
 * Read the in-browser database (e2e only: the app exposes a read-only query hook when
 * window.__GTM_E2E__ is set, never in production). Lets an e2e assert the database as well as
 * the screen (BR-2, DoD "checks the screen and the database").
 */
export async function dbQuery<T = Record<string, unknown>>(page: Page, sql: string, params: unknown[] = []): Promise<T[]> {
  await page.waitForFunction(() => !!(window as unknown as { __GTM_TEST_DB__?: unknown }).__GTM_TEST_DB__, null, { timeout: 15000 });
  return page.evaluate(
    async ([q, p]) => {
      const hook = (window as unknown as { __GTM_TEST_DB__: { query: (s: string, a: unknown[]) => Promise<unknown[]> } }).__GTM_TEST_DB__;
      return hook.query(q as string, p as unknown[]);
    },
    [sql, params] as const,
  ) as Promise<T[]>;
}

// The signed-in shell renders at once, but anything backed by the browser database (the backup
// chip, Settings) appears only after the storage stack is loaded on demand and PGlite opens
// (UI-92 keeps it out of the first-load bundle). That took up to 5.1 s after hydration on a
// loaded WebKit runner, beyond the default 5 s expect wait (issue #10, D166). The app marks the
// outcome on <body data-storage="ready|failed">; wait for that event, then assert as usual.
// Since D352 the e2e database lives in IndexedDB (so reloads keep data), and Playwright's
// WebKit on a loaded Linux runner took 11-17 s to open it; 30 s leaves room (D358).
export const STORAGE_OPEN_TIMEOUT_MS = 30_000;
// D207: WebKit CI runs now pass 30 s opening it (PR 133, many waits at exactly 30 s), so WebKit
// waits up to 60 s, inside its 90 s per-test budget.
export const WEBKIT_STORAGE_OPEN_TIMEOUT_MS = 60_000;

export async function waitForStorage(page: Page): Promise<void> {
  const body = page.locator("body[data-storage]");
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  await body.waitFor({ state: "attached", timeout: webkit ? WEBKIT_STORAGE_OPEN_TIMEOUT_MS : STORAGE_OPEN_TIMEOUT_MS });
  const outcome = await body.getAttribute("data-storage");
  if (outcome !== "ready") throw new Error(`local storage did not open: data-storage="${outcome ?? ""}"`);
}

/**
 * D232: Today keeps mounting panels after storage opens, the Review panel last. On loaded Firefox
 * runners a click sent before that sometimes never reached its handler (D230, issue #171), so
 * tests that click on Today wait for it first. Assertions are unchanged.
 */
export async function waitForToday(page: Page): Promise<void> {
  await waitForStorage(page);
  await page.getByRole("region", { name: "Review accounts" }).waitFor({ state: "visible", timeout: 30_000 });
}

/**
 * axe on the page as it is now (D664). In Firefox the scan runs on a static copy of the live
 * page's DOM and styles in a second tab: Playwright's Firefox build (1.65.1) segfaults its
 * content process when axe walks a large live page of this app (the browser database's
 * WebAssembly heap is resident there, #105), while the same DOM and CSS as a static page never
 * crash. axe reads only the DOM and computed styles, so the copy is checked against the same
 * rules; form values and open/closed states are copied with it. Chromium and WebKit scan the
 * live page.
 */
export async function scanAxe(page: Page, browserName: string, include?: string): Promise<Awaited<ReturnType<AxeBuilder["analyze"]>>> {
  const builder = (p: Page) => (include ? new AxeBuilder({ page: p }).include(include) : new AxeBuilder({ page: p }));
  if (browserName !== "firefox") return builder(page).analyze();
  // D238: the copy is a snapshot, so take it only once the screen has rendered its landmark and
  // heading (a live scan used to give the page that time while it ran).
  await page.locator("main h1, [role='main'] h1").first().waitFor({ state: "attached", timeout: 30_000 }).catch(() => undefined);
  const html = await page.evaluate(() => {
    for (const el of document.querySelectorAll("input")) {
      if (el.type === "checkbox" || el.type === "radio") el.toggleAttribute("checked", el.checked);
      else el.setAttribute("value", el.value);
    }
    for (const el of document.querySelectorAll("textarea")) el.textContent = el.value;
    for (const el of document.querySelectorAll("option")) el.toggleAttribute("selected", el.selected);
    for (const el of document.querySelectorAll("details")) el.toggleAttribute("open", el.open);
    const doc = document.documentElement.cloneNode(true) as HTMLElement;
    for (const s of doc.querySelectorAll("script")) s.remove();
    const base = document.createElement("base");
    base.href = location.href;
    doc.querySelector("head")?.prepend(base);
    return "<!DOCTYPE html>" + doc.outerHTML;
  });
  const copy = await page.context().newPage();
  try {
    await copy.setContent(html, { waitUntil: "load" });
    return await builder(copy).analyze();
  } finally {
    await copy.close();
  }
}
