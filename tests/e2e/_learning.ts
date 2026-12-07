import { type Page } from "@playwright/test";
import { gotoApp, waitForStorage, type CleanPage, type E2EConfig } from "./_support";

// BP-28 e2e helpers (tests-ahead draft). The app seeds this state into the browser database only
// when Playwright set window.__GTM_E2E__ (never in production): the builder adds `seedBp28` next to
// the earlier seeds, writing proposals through the real BP-28 code and regression results through
// BP-20's runner fed by the in-browser fakes. Model calls go to the in-browser fake Anthropic.
export interface SeedProposal {
  bucket: "features" | "processes" | "research_methods" | "audits" | "front_back_end";
  title: string;
  /** null for features and front/back-end ideas (D612). */
  configKey: string | null;
  diff: Array<{ path: string; before: string; after: string }>;
  evidence: string;
  /** BP-20 regression result the fake runner gives this proposal. */
  regression?: "pass" | "fail" | "over_cost_cap";
}
export interface SeedVariant {
  id: string;
  segment: string;
  trials: number;
  positives: number;
}
export interface Bp28Seed {
  proposals?: SeedProposal[];
  /** One proposal already approved: config version 2 in canary; drafts exist under versions 1 and 2. */
  applied?: { title: string };
  /** A lesson on the Lessons tab with these variants. */
  variants?: SeedVariant[];
}
export interface LearningConfig extends E2EConfig {
  seedBp28?: Bp28Seed;
}

export const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Avery Founder" };

export async function gotoLearning(page: Page, path: string, seedBp28: Bp28Seed): Promise<CleanPage> {
  const clean = await gotoApp(page, path, { ...signedIn, seedBp28 } as E2EConfig);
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

export async function n(page: Page, sql: string): Promise<number> {
  return (await readDb<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`))[0].n;
}

/** Row counts that a read-only control must leave unchanged (expectNoDataChange). */
export async function snapshotCounts(page: Page): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [k, sql] of Object.entries({
    proposals_open: "select 1 from proposals where status = 'proposed'",
    proposals_applied: "select 1 from proposals where status in ('approved','canary','kept','rolled_back')",
    agent_configs: "select 1 from agent_configs",
    changelog: "select 1 from config_changelog",
    audit: "select 1 from audit_log",
  })) out[k] = await n(page, sql);
  return out;
}

export const SKELETON: SeedProposal = {
  bucket: "processes",
  title: "Shorter first emails",
  configKey: "skeletons",
  diff: [{ path: "skeletons.A.first_email_words", before: "90", after: "60" }],
  evidence: "3 meetings from 60 accounts vs 1 from 58 before",
  regression: "pass",
};
export const IDEA: SeedProposal = {
  bucket: "features",
  title: "Show the reply-time chart on Today",
  configKey: null,
  diff: [{ path: "idea", before: "", after: "Show the reply-time chart on Today" }],
  evidence: "Opened the reply list 14 times last week",
};
