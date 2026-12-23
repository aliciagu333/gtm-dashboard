/**
 * Setup's "Connect Claude" step (D264), right after the data-use notice and before the website is
 * read, which is the first thing that needs Claude. Done once a key is saved. It never blocks: it
 * can be skipped for this visit, and a founder already past "Your company" isn't pulled back.
 */
import type { PgClient } from "../db/client";
import type { SetupStepRegistry } from "../contracts/setup-steps";

export const CLAUDE_STEP_ORDER = 18;

const skipKey = (ws: string): string => `gtm.setup.claude.skipped:${ws}`;
/** Kept in memory too, for a browser that refuses session storage. */
const skippedHere = new Set<string>();

export function skipClaude(ws: string): void {
  skippedHere.add(ws);
  try {
    sessionStorage.setItem(skipKey(ws), "1");
  } catch {
    // Storage is blocked: the in-memory note covers this page.
  }
}

export function claudeSkipped(ws: string): boolean {
  if (skippedHere.has(ws)) return true;
  try {
    return sessionStorage.getItem(skipKey(ws)) === "1";
  } catch {
    return false;
  }
}

export function registerClaudeStep(
  registry: SetupStepRegistry,
  db: Pick<PgClient, "query">,
  opts: { hasKey: () => Promise<boolean>; skipped: () => boolean },
): void {
  registry.register({
    id: "claude",
    order: CLAUDE_STEP_ORDER,
    home: "D264",
    isDone: async (ctx) => {
      if (opts.skipped() || (await opts.hasKey())) return true;
      const r = await db.query<{ ok: boolean }>(
        "select coalesce(product_profile->>'confirmed_at', '') <> '' as ok from workspaces where id = $1",
        [ctx.ws],
      );
      return r.rows[0]?.ok === true;
    },
  });
}
