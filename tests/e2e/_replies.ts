import { type Page } from "@playwright/test";
import { gotoApp, waitForStorage, type CleanPage, type E2EConfig } from "./_support";

// BP-15 e2e helpers. The app seeds these replies into the browser database only when Playwright
// set window.__GTM_E2E__ (never in production), through the same capture path BP-03e's fake Gmail
// feeds, and model calls go to the in-browser fake Anthropic.
export interface SeedReply {
  person: string;
  company: string;
  email: string;
  text: string;
  /** What the fake triage answers (both runs); omitted = the code rules only. */
  intent?: string;
  /** What the fake drafter answers. */
  draft?: string;
  minutesAgo?: number;
  /** BP-03e's header verdict. */
  auto?: boolean;
}

export interface ReplyConfig extends E2EConfig {
  seedReplies?: SeedReply[];
  /** "Sort replies with AI" already on (REPLY.ai.toggle tested separately). */
  aiSorting?: boolean;
  /** Earlier messages in the thread (our step 1). */
  seedThread?: boolean;
}

export const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Avery Founder" };

export async function gotoReplies(page: Page, path: string, cfg: ReplyConfig): Promise<CleanPage> {
  const clean = await gotoApp(page, path, { ...signedIn, ...cfg } as E2EConfig);
  await waitForStorage(page);
  return clean;
}

/** Read the browser database (the SELECT-only e2e hook BP-03e adds; same hook as its dbQuery). */
export async function readDb<T = Record<string, unknown>>(page: Page, sql: string, params: unknown[] = []): Promise<T[]> {
  await page.waitForFunction(() => typeof (window as unknown as { __GTM_E2E_QUERY__?: unknown }).__GTM_E2E_QUERY__ === "function", null, { timeout: 15000 });
  return page.evaluate(
    ([q, p]) => (window as unknown as { __GTM_E2E_QUERY__: (s: string, p: unknown[]) => Promise<unknown[]> }).__GTM_E2E_QUERY__(q as string, p as unknown[]),
    [sql, params] as const,
  ) as Promise<T[]>;
}

export const DANA: SeedReply = {
  person: "Dana Reyes",
  company: "Brightwell Freight",
  email: "dana@brightwell.example.com",
  text: "This is timely. Can we talk Thursday or Friday?",
  intent: "meeting_request",
  draft: "Hi Dana,\n\nThursday or Friday afternoon both work.\n\nAvery",
  minutesAgo: 40,
};
