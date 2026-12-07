/**
 * The setup wizard's step registry (contract CT-1/setup-steps, D184; SCREENS_SPEC §2). Later
 * prompts add their steps here without rewriting the wizard: BP-04b (stage 30, sales cycle 35,
 * pace 50), BP-05a (step 0, 40), BP-03e/BP-11 (inbox, replies, sending health, legal), BP-16
 * (booking). Setup resumes at the first step (by order) whose answers are not saved yet, worked
 * out from saved data only (no progress table); reading it never writes (UI-28, UI-91).
 *
 * BP-04a's own steps: the data-use notice (order 15, F-S1-08) and step 2 "Your company" (order
 * 20, F-S1-04). Step 1 "Who approves?" (order 10) is not in v1 (D118), so the notice is the
 * first step shown and has no Back.
 */
import type { PgClient } from "../db/client";
import type { SetupStepContext, SetupStepDef, SetupStepRegistry } from "../contracts/setup-steps";

export type { SetupStepContext, SetupStepDef, SetupStepRegistry };

/** A fresh, empty registry; the app's own instance registers the real steps. */
export function createSetupRegistry(): SetupStepRegistry {
  const all: SetupStepDef[] = [];
  const sorted = (): SetupStepDef[] => [...all].sort((a, b) => a.order - b.order);
  return {
    register(step) {
      if (all.some((s) => s.id === step.id)) throw new Error(`setup step ${step.id} is already registered`);
      if (all.some((s) => s.order === step.order)) throw new Error(`setup step order ${step.order} is taken`);
      all.push(step);
    },
    steps: () => sorted(),
    async resumeAt(ctx) {
      for (const s of sorted()) if (!(await s.isDone(ctx))) return s;
      return null;
    },
  };
}

export const SETUP_ORDER = { notice: 15, company: 20 } as const;

type Reader = Pick<PgClient, "query">;

async function yes(db: Reader, sql: string, ws: string): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>(sql, [ws]);
  return r.rows[0]?.ok === true;
}

/** Registers BP-04a's steps: the data-use notice and step 2 "Your company". */
export function registerSetupSteps(registry: SetupStepRegistry, db: Reader): void {
  registry.register({
    id: "notice",
    order: SETUP_ORDER.notice,
    home: "BP-04a",
    isDone: (ctx) =>
      yes(
        db,
        `select exists (select 1 from memberships where workspace_id = $1 and role = 'owner'
            and status <> 'removed' and data_notice_ack_at is not null) as ok`,
        ctx.ws,
      ),
  });
  registry.register({
    id: "company",
    order: SETUP_ORDER.company,
    home: "BP-04a",
    isDone: (ctx) => yes(db, "select coalesce(product_profile->>'confirmed_at', '') <> '' as ok from workspaces where id = $1", ctx.ws),
  });
}
