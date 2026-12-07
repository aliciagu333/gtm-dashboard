/**
 * Stage, setup and Today wiring (client-only, BP-04b). Loads what the setup steps, Settings ->
 * Basics and Today show, and (e2e only, when Playwright set window.__GTM_E2E__) brings the
 * workspace to a known setup state through the REAL actions, never through direct writes.
 * Loaded on demand with import() so storage code stays out of the first-load bundle (UI-92).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { runAction } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { readActiveConfig, readCurrentStage, type ActiveConfig } from "@/lib/stage/config";
import { markAgentCardSeen, pickSalesCycle, pickTraction, previewSwitch, savePace } from "@/lib/stage/actions";
import { registerStageSteps } from "@/lib/stage/setup-steps";
import { listBlockers, type BlockerList } from "@/lib/setup/blockers";
import { readPlainLanguage } from "@/lib/ui/plain-language";
import type { SetupStepDef, SetupStepRegistry } from "@/lib/contracts/setup-steps";
import { registerStep0 } from "@/lib/research/step0";
import { loadStep0View, type Step0View } from "./step0-view";

export const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });

const TRACTION_FOR: Record<CompanyStage, "no_customers" | "customers_1_30" | "repeatable"> = {
  pre_seed: "no_customers",
  seed: "customers_1_30",
  series_a_plus: "repeatable",
};

async function hasColumn(db: Db, table: string, column: string): Promise<boolean> {
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2",
    [table, column],
  );
  return Number(r.rows[0].n) > 0;
}

/**
 * E2E only: `setup: "company_done"` marks BP-04a's company step done (when BP-04a's columns
 * exist); `setup: "complete"` also answers steps 3, cycle and 5 (stage from `stage`, cycle
 * 1–3 months, 20 minutes, goal 3) and marks the agent card seen unless `agentCardSeen` is
 * false. Fixed idempotency ids make a reload a no-op, so a saved state is never re-seeded.
 */
export async function seedStageForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const ctx = ownerCtx(ws);
  if (cfg.setup === "company_done" || cfg.setup === "complete" || cfg.setup === "stage_done") {
    const profile = await hasColumn(db, "workspaces", "product_profile");
    const notice = await hasColumn(db, "memberships", "data_notice_ack_at");
    if (profile || notice) {
      await runAction(db, ctx, {
        name: "e2e.seed.company",
        idempotencyId: `e2e-seed-company:${ws}`,
        subject: ws,
        run: async (tx) => {
          if (profile) {
            await tx.query(
              `update workspaces set product_profile = jsonb_build_object('product', 'Docs search', 'customer', 'Support teams',
                 'value', 'Faster answers', 'offering_kind', $2::text, 'confirmed_at', now()) where id = $1 and product_profile is null`,
              [ws, cfg.offering ?? "product"],
            );
          }
          if (notice) {
            await tx.query("update memberships set data_notice_ack_at = now() where workspace_id = $1 and data_notice_ack_at is null", [ws]);
          }
          return null;
        },
      });
    }
  }
  if (cfg.setup === "complete" && (await readCurrentStage(db, ws)) === null) {
    await pickTraction(db, ctx, { traction: TRACTION_FOR[cfg.stage ?? "seed"], idempotencyId: `e2e-seed-stage:${ws}` });
    await pickSalesCycle(db, ctx, { cycle: "1_3m", idempotencyId: `e2e-seed-cycle:${ws}` });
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

// --- setup host --------------------------------------------------------------------------------

export type StageStepId = "stage" | "cycle" | "step0" | "pace";

export interface SetupView {
  /** The first unfinished BP-04b step, or null when they are all done. */
  step: StageStepId | null;
  stage: CompanyStage | null;
  plain: boolean;
  /** BP-05a: what step 0 shows (the saved list), read before the screen paints. */
  step0: Step0View | null;
}

/** A minimal in-page step registry for the BP-04b setup host (BP-04a's wizard replaces it). */
function hostRegistry(): SetupStepRegistry {
  const all: SetupStepDef[] = [];
  const sorted = () => [...all].sort((a, b) => a.order - b.order);
  return {
    register(step) {
      if (all.some((s) => s.id === step.id || s.order === step.order)) throw new Error(`setup step ${step.id} clashes`);
      all.push(step);
    },
    steps: () => sorted(),
    async resumeAt(ctx) {
      for (const s of sorted()) if (!(await s.isDone(ctx))) return s;
      return null;
    },
  };
}

export async function loadSetupView(db: Db, ws: string): Promise<SetupView> {
  const registry = hostRegistry();
  registerStageSteps(registry, db);
  registerStep0(registry, db);
  const next = await registry.resumeAt({ ws });
  const step = (next?.id as StageStepId | undefined) ?? null;
  return {
    step,
    stage: await readCurrentStage(db, ws),
    plain: await readPlainLanguage(db, ws),
    step0: step === "step0" ? await loadStep0View(db, ws) : null,
  };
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
