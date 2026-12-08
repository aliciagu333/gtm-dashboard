import { type Page } from "@playwright/test";
import { gotoApp, waitForStorage, type CleanPage, type E2EConfig } from "./_support";

// BP-26 e2e helpers. The app seeds this state into the browser database only when Playwright set
// window.__GTM_E2E__ (never in production), and Outlook runs against the in-browser fake Graph and
// fake MSAL (the tests/support/fake-outlook.ts behaviour, bundled next to src/fakes/gmail.ts), so
// nothing here reaches Microsoft or sends to anyone.
export interface Bp26Seed {
  /** How the fake MSAL popup answers "Connect Outlook". */
  outlookMsal?: "ok" | "consent_required" | "admin_approval";
  /** An Outlook mailbox already connected, with `queuedSends` queued sends on it. */
  outlookConnected?: { queuedSends?: number };
  /** `count` people on the Accounts list (region unknown); the listed indexes are suppressed. */
  bulkPeople?: { count: number; suppressed?: number[] };
  /** A not-now reply received `daysAgo` days ago, with its task. */
  notNow?: { daysAgo: number };
  /** A meeting-request reply draft; the person's confirmed zone (null = unknown). */
  meetingRequestDraft?: { timeZone: string | null; approved?: boolean };
  /** An out-of-office reply (auto-reply headers) naming a delegate; `suppressed` = the delegate opted out. */
  oooDelegate?: { suppressed?: boolean };
  /** A closed-lost account lost `lostDaysAgo` days ago; a dated signal `signalDaysAfterLoss` after it (null = none). */
  lostAccount?: { lostDaysAgo: number; signalDaysAfterLoss: number | null; suppressed?: boolean };
  /** A meeting that started an hour ago and was marked no-show, in the prospect's zone. */
  noShow?: { timeZone: string };
  /** A referral reply naming Jo Kim; `suppressed` = Jo already opted out. */
  referral?: { suppressed?: boolean };
  /** Every untrusted field carries an XSS payload (SEC-50). */
  xssPayloads?: boolean;
}

export const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Avery Founder" };

export async function openBp26(page: Page, path: string, seedBp26: Bp26Seed = {}): Promise<CleanPage> {
  const clean = await gotoApp(page, path, { ...signedIn, seedBp26 } as E2EConfig);
  await waitForStorage(page);
  return clean;
}

/** Read the browser database (the SELECT-only e2e hook BP-03e adds; the same hook as its dbQuery). */
export async function readDb<T = Record<string, unknown>>(page: Page, sql: string, params: unknown[] = []): Promise<T[]> {
  await page.waitForFunction(() => typeof (window as unknown as { __GTM_E2E_QUERY__?: unknown }).__GTM_E2E_QUERY__ === "function", null, { timeout: 15000 });
  return page.evaluate(
    ([q, p]) => (window as unknown as { __GTM_E2E_QUERY__: (s: string, p: unknown[]) => Promise<unknown[]> }).__GTM_E2E_QUERY__(q as string, p as unknown[]),
    [sql, params] as const,
  ) as Promise<T[]>;
}

export async function n(page: Page, sql: string, params: unknown[] = []): Promise<number> {
  return (await readDb(page, sql, params)).length;
}
