/**
 * The Owner's compliance-review switch (BP-33, F-S8-06). When on, a draft needs "Claims OK" from a
 * flagged reviewer on its current text before the Owner can approve it; the merge enforces the same
 * rule for signed ops (workspace.require_compliance, compliance.claims_ok). Only the Owner turns it
 * on or off.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";

export async function readComplianceRequired(db: Pick<Db, "query">, ws: string): Promise<boolean> {
  const r = await db.query<{ on: boolean }>("select compliance_required as on from workspaces where id = $1", [ws]);
  return r.rows[0]?.on === true;
}

export async function setComplianceRequired(db: Db, ctx: ActionContext, on: boolean): Promise<ActionResult<{ on: boolean }>> {
  return runAction(db, ctx, {
    name: "workspace.require_compliance",
    idempotencyId: `workspace.require_compliance:${ctx.ws}:${on}:${globalThis.crypto.randomUUID()}`,
    allowRoles: ["owner"],
    input: on,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("update workspaces set compliance_required = $2 where id = $1", [ctx.ws, on]);
      return { on };
    },
  });
}
