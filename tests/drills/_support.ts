// Browser drill support (BP-13b, D480): the drills run the real static build on Chromium,
// WebKit and Firefox with the in-browser fakes. Playwright sets `drill: true` in window.__GTM_E2E__
// (never set in normal use, never honoured in production); the app then exposes
// window.__GTM_DRILL__ — a test bridge the BP-13b builder adds next to src/lib/app/fakes-bridge.ts.
// The fake Drive, fake Gmail and fake clock keep their state in localStorage keys starting
// "gtm-drill:", so wiping the site's IndexedDB (a Safari purge) leaves "Google" intact.
// Unlocked support (D133): adapt names here, never in an assertion.
import { type Page, expect } from "@playwright/test";
import { gotoApp, waitForStorage, type E2EConfig } from "../e2e/_support";

export const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Founder Example" };
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const DANA = "dana@example.com";
export const LEE = "lee@example.com";

export interface DrillBridge {
  query(sql: string, params?: unknown[]): Promise<Array<Record<string, unknown>>>;
  advance(ms: number): Promise<void>;
  queue(to: string, sendKey: string): Promise<{ sendId: string; messageId: string }>;
  /** canSend, then the outbox worker; returns the outcome name or the gate's refusal code. */
  trySend(sendId: string): Promise<{ result: string; code?: string }>;
  processSend(sendId: string): Promise<{ result: string }>;
  backupNow(): Promise<{ ok: boolean; code?: string }>;
  suppress(email: string, reason: string): Promise<void>;
  gmail: {
    sendCount(): Promise<number>;
    sentTo(address: string): Promise<number>;
    sentWithMessageId(messageId: string): Promise<number>;
    deliverReply(from: string, inReplyTo: string, body: string): Promise<void>;
    failNext(op: string, fault: Record<string, unknown>, times?: number): Promise<void>;
  };
  drive: {
    backupCount(): Promise<number>;
    truncateNewestBackup(): Promise<void>;
    setFull(on: boolean): Promise<void>;
    /** Close the tab (reload) in the middle of the next upload. */
    interruptNextUpload(): Promise<void>;
  };
  /** A second device: a copy of this database from the newest backup, on the same fake Drive and Gmail. */
  secondDevice: { processSend(deviceId: string, sendId: string): Promise<{ result: string }> };
  disableGoogleClient(): Promise<void>;
  fillDeviceQuota(): Promise<void>;
}

const drillCfg = (extra: Record<string, unknown> = {}) => ({ ...signedIn, drill: true, ...extra }) as unknown as E2EConfig;

export async function openDrill(page: Page, path = "/", extra: Record<string, unknown> = {}) {
  const clean = await gotoApp(page, path, drillCfg(extra));
  await waitForStorage(page);
  await page.waitForFunction(() => !!(window as unknown as { __GTM_DRILL__?: unknown }).__GTM_DRILL__, null, { timeout: 15_000 });
  return clean;
}

/** Call a bridge method by dotted path, e.g. drill(page, "gmail.sendCount"). */
export async function drill<T = unknown>(page: Page, method: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(
    async ({ method, args }) => {
      let target: unknown = (window as unknown as { __GTM_DRILL__: unknown }).__GTM_DRILL__;
      let self: unknown = target;
      for (const part of method.split(".")) {
        self = target;
        target = (target as Record<string, unknown>)[part];
      }
      return (target as (...a: unknown[]) => unknown).apply(self, args);
    },
    { method, args },
  ) as Promise<T>;
}

export async function rows(page: Page, sql: string, params: unknown[] = []) {
  return drill<Array<Record<string, unknown>>>(page, "query", sql, params);
}

/** Safari ITP purge: delete every IndexedDB database of the site, then reopen the app.
 *  D223: a real purge happens while the site is closed. Deleting while the app's own database
 *  connection is open is only "blocked", and WebKit drops that pending delete when the page
 *  navigates away, so nothing was purged. Leave the app first (a static file of the same site),
 *  then delete and wait until each delete has really finished. */
export async function purgeAndReopen(page: Page, path = "/") {
  await page.goto("/build-info.json");
  await page.evaluate(async () => {
    const dbs = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise<void>((res, rej) => {
            if (!d.name) return res();
            const req = indexedDB.deleteDatabase(d.name);
            req.onsuccess = () => res();
            req.onerror = () => rej(new Error(`purge of ${d.name} failed`));
          }),
      ),
    );
    const left = (await indexedDB.databases?.()) ?? [];
    if (left.length) throw new Error(`purge left ${left.map((d) => d.name).join(", ")}`);
  });
  await openDrill(page, path);
}

export async function tableCounts(page: Page, tables: string[]) {
  const out: Record<string, number> = {};
  // BP-13's restore_hold row is the restore's own bookkeeping, not the founder's data (D482).
  for (const t of tables) {
    const where = t === "settings_local" ? " where name <> 'restore_hold'" : "";
    out[t] = Number((await rows(page, `select count(*)::int as n from ${t}${where}`))[0].n);
  }
  return out;
}

/** Text a founder sees must be words, not raw error names or codes. */
export async function expectPlain(text: string | null) {
  expect(text ?? "").not.toMatch(/Error\b|Exception|QuotaExceeded|invalid_client|\b40[13]\b|undefined/);
  expect((text ?? "").trim().length).toBeGreaterThan(11);
}
