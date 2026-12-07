/**
 * BP-04b's setup steps in the wizard's step registry (contract CT-1/setup-steps, D184):
 * step 3 "Where you are" (order 30), the sales-cycle question (35) and step 5 "Time and pace"
 * (50). BP-05a's step 0 (order 40) slots in between. Done state is read from saved answers
 * only (no progress table) and reading it never writes, so a founder who leaves at step 5
 * comes back to step 5.
 */
import type { Db } from "../db/open";
import type { SetupStepRegistry } from "../contracts/setup-steps";

export const STAGE_STEP_ORDER = { stage: 30, cycle: 35, pace: 50 } as const;

export function registerStageSteps(registry: SetupStepRegistry, db: Db): void {
  const one = async (sql: string, ws: string): Promise<boolean> => {
    const r = await db.query<{ ok: boolean }>(sql, [ws]);
    return r.rows[0]?.ok === true;
  };
  registry.register({
    id: "stage",
    order: STAGE_STEP_ORDER.stage,
    home: "BP-04b",
    isDone: (ctx) => one("select current_stage is not null as ok from workspaces where id = $1", ctx.ws),
  });
  registry.register({
    id: "cycle",
    order: STAGE_STEP_ORDER.cycle,
    home: "BP-04b",
    isDone: (ctx) => one("select sales_cycle is not null as ok from workspaces where id = $1", ctx.ws),
  });
  registry.register({
    id: "pace",
    order: STAGE_STEP_ORDER.pace,
    home: "BP-04b",
    isDone: (ctx) =>
      one(
        `select w.weekly_goal is not null and exists (
           select 1 from memberships m where m.workspace_id = w.id and m.role = 'owner'
              and m.status <> 'removed' and m.time_budget_min is not null) as ok
           from workspaces w where w.id = $1`,
        ctx.ws,
      ),
  });
}
