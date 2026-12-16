/**
 * BP-30 e2e fixtures (client-only; runs only when Playwright set window.__GTM_E2E__, never in normal
 * use): plain accounts for the Enrich button (same rows as BP-32's team fixture, so both can run).
 */
import type { Db } from "@/lib/db/open";
import { runAction } from "@/lib/db/action";

export async function seedLaterForE2E(db: Db, ws: string, cfg: { seedAccounts?: { count: number } }): Promise<void> {
  if (!cfg.seedAccounts) return;
  await runAction(db, { role: "owner", ws, actorId: null }, {
    name: "e2e.seed.accounts",
    idempotencyId: `e2e-seed-accounts:${ws}`,
    run: async (tx) => {
      for (let i = 1; i <= cfg.seedAccounts!.count; i++) {
        await tx.query("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) on conflict do nothing", [ws, `team-${i}.example.com`, `Team Account ${i}`]);
      }
      return null;
    },
  });
}
