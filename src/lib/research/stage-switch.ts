/**
 * After a stage switch (AGENTS §6, D170; BP-04b's switchStage makes the new config version):
 * every account the Owner has not approved yet gets the new rubric, with each new criterion
 * "unknown" (never "not met": nobody has looked yet), a verify job for agent 4, and a new tier
 * read from the new rubric only. Approved and later accounts keep the rubric they were approved
 * on. A batch running at the switch stops at its next account (runBatch, runResearcher).
 */
import type { Db } from "../db/open";
import { jobKey, CURRENT_JOB_SCHEMA_VERSION } from "../jobs/queue";
import { readActiveConfig } from "../stage/config";
import { activeCriteria } from "./rubric";
import { retierWith } from "./tiers";
import type { ResearcherDeps } from "./researcher";

/** Statuses before the Owner's approval: these move to the new rubric. */
export const UNAPPROVED_STATUSES = ["universe", "watch", "queued", "awaiting_owner", "parked"] as const;

export async function applyStageSwitch(
  db: Db,
  _deps: Partial<ResearcherDeps>,
  input: { ws: string; nowMs: number },
): Promise<{ accounts: number; version: number | null }> {
  const config = await readActiveConfig(db, input.ws);
  if (!config) return { accounts: 0, version: null };
  const criteria = await activeCriteria(db, input.ws);
  const accts = await db.query<{ id: string }>(
    "select id from accounts where workspace_id = $1 and status = any($2::text[]) order by created_at, id",
    [input.ws, [...UNAPPROVED_STATUSES]],
  );
  for (const { id } of accts.rows) {
    await db.writeInfra(`stage.switch.rubric:${id}:${config.configId}`, async (tx) => {
      for (const c of criteria) {
        await tx.query(
          `insert into criterion_checks (workspace_id, account_id, criterion_id, state, checked_at)
           values ($1, $2, $3, 'unknown', now())
           on conflict (account_id, criterion_id) do nothing`,
          [input.ws, id, c.id],
        );
      }
      await retierWith(tx, input.ws, id);
      const payload = { accountId: id, after: "stage_switch", version: config.version };
      await tx.query(
        `insert into jobs (workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
         values ($1, 'verify', $2::jsonb, $3, $4, now(), 'queued', 0, 3)
         on conflict (workspace_id, idempotency_key) do nothing`,
        [input.ws, JSON.stringify(payload), CURRENT_JOB_SCHEMA_VERSION, jobKey("verify", input.ws, payload)],
      );
    });
  }
  return { accounts: accts.rows.length, version: config.version };
}
