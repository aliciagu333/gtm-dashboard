import { type Page } from "@playwright/test";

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

export async function gotoApp(page: Page, path: string, cfg: E2EConfig = {}): Promise<CleanPage> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
    else if (m.type() === "warning" && /hydrat|Warning:/i.test(m.text())) errors.push(`hydration: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    const u = r.url();
    if (u.startsWith("http://localhost")) errors.push(`requestfailed: ${u}`);
  });
  await page.addInitScript((c) => {
    (window as unknown as { __GTM_E2E__: unknown }).__GTM_E2E__ = c;
  }, cfg as unknown as Record<string, unknown>);
  await page.goto(path);
  await page.waitForSelector("body[data-hydrated='true']", { timeout: 15000 }).catch(() => {});
  return { errors };
}

/**
 * BP-03e: read the browser database from an e2e test (contract rows assert the database as
 * well as the screen, BR-2). The app exposes a SELECT-only hook only when Playwright set
 * window.__GTM_E2E__ and the build is not production.
 */
export async function dbQuery<T = Record<string, unknown>>(page: Page, sql: string, params: unknown[] = []): Promise<T[]> {
  await page.waitForFunction(() => typeof (window as unknown as { __GTM_E2E_QUERY__?: unknown }).__GTM_E2E_QUERY__ === "function", null, { timeout: 15000 });
  return page.evaluate(
    ([q, p]) => (window as unknown as { __GTM_E2E_QUERY__: (s: string, p: unknown[]) => Promise<unknown[]> }).__GTM_E2E_QUERY__(q as string, p as unknown[]),
    [sql, params] as const,
  ) as Promise<T[]>;
}
