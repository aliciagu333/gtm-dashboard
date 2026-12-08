/**
 * Stage and Today wiring (client-only, BP-04b). Loads what Settings ->
 * Basics and Today show, and (e2e only, when Playwright set window.__GTM_E2E__) brings the
 * workspace to a known setup state through the REAL actions, never through direct writes.
 * Loaded on demand with import() so storage code stays out of the first-load bundle (UI-92).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { readActiveConfig, readCurrentStage, type ActiveConfig } from "@/lib/stage/config";
import { markAgentCardSeen, pickSalesCycle, pickTraction, previewSwitch, savePace } from "@/lib/stage/actions";
import { listBlockers, type BlockerList } from "@/lib/setup/blockers";
import { readPlainLanguage } from "@/lib/ui/plain-language";

export const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });

const TRACTION_FOR: Record<CompanyStage, "no_customers" | "customers_1_30" | "repeatable"> = {
  pre_seed: "no_customers",
  seed: "customers_1_30",
  series_a_plus: "repeatable",
};

/**
 * E2E only, run after BP-04a's seedSetupForE2E (which does the notice and company step):
 * `setup: "complete"` also answers steps 3, cycle and 5 (stage from `stage`, cycle
 * 1–3 months, 20 minutes, goal 3) and marks the agent card seen unless `agentCardSeen` is
 * false. Fixed idempotency ids make a reload a no-op, so a saved state is never re-seeded.
 */
export async function seedStageForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const ctx = ownerCtx(ws);
  if (cfg.setup === "complete" && (await readCurrentStage(db, ws)) === null) {
    await pickTraction(db, ctx, { traction: TRACTION_FOR[cfg.stage ?? "seed"], idempotencyId: `e2e-seed-stage:${ws}` });
    await pickSalesCycle(db, ctx, { cycle: cfg.cycle ?? "1_3m", idempotencyId: `e2e-seed-cycle:${ws}` });
    await savePace(db, ctx, { minutes: 20, weeklyGoal: 3, idempotencyId: `e2e-seed-pace:${ws}` });
    if (cfg.agentCardSeen !== false) await markAgentCardSeen(db, ctx, { idempotencyId: `e2e-seed-card:${ws}` });
  } else if (cfg.setup === "stage_done" && (await readCurrentStage(db, ws)) === null) {
    // BP-05a: steps up to the sales cycle done, so /setup opens step 0 for this stage.
    await pickTraction(db, ctx, { traction: TRACTION_FOR[cfg.stage ?? "seed"], idempotencyId: `e2e-seed-stage:${ws}` });
    await pickSalesCycle(db, ctx, { cycle: "1_3m", idempotencyId: `e2e-seed-cycle:${ws}` });
    if (cfg.agentCardSeen === true) await markAgentCardSeen(db, ctx, { idempotencyId: `e2e-seed-card:${ws}` });
  } else if (cfg.agentCardSeen === true) {
    await markAgentCardSeen(db, ctx, { idempotencyId: `e2e-seed-card:${ws}` });
  }
}

// --- Today ---------------------------------------------------------------------------------------

export interface TodayView {
  plain: boolean;
  agentCardSeen: boolean;
  blockers: BlockerList;
}

export async function loadTodayView(db: Db, ws: string, hasClaudeKey: boolean): Promise<TodayView> {
  const seen = await db.query<{ s: string | null }>(
    "select agent_card_seen_at::text as s from memberships where workspace_id = $1 and role = 'owner' and status <> 'removed' limit 1",
    [ws],
  );
  return {
    plain: await readPlainLanguage(db, ws),
    agentCardSeen: !!seen.rows[0]?.s,
    blockers: await listBlockers(db, { ws, hasClaudeKey }),
  };
}

// --- Settings -> Basics --------------------------------------------------------------------------

export interface BasicsView {
  plain: boolean;
  config: ActiveConfig | null;
}

export async function loadBasicsView(db: Db, ws: string): Promise<BasicsView> {
  return { plain: await readPlainLanguage(db, ws), config: await readActiveConfig(db, ws) };
}

export { previewSwitch };
