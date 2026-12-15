/**
 * The Owner's compliance-review switch (BP-33, F-S8-06). When on, a draft needs "Claims OK" from a
 * flagged reviewer on its current text before the Owner can approve it; the merge enforces the same
 * rule for signed ops (workspace.require_compliance, compliance.claims_ok). Only the Owner turns it
 * on or off.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { canDo } from "@/lib/permissions/map";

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

/**
 * A flagged compliance reviewer's verdict on a draft's current text (BP-33, COMPLY.review): "Claims
 * OK" or "Needs a change", recorded through the action wrapper (audit log) for the exact content
 * hash it covers. Only an Admin or Member with the compliance_reviewer flag may record it; it never
 * approves a send (the Owner still approves, and the merge rejects an approval without it, D662).
 */
export async function recordComplianceVerdict(
  db: Db,
  ctx: ActionContext,
  o: { sequenceId: string; contentHash: string; verdict: "claims_ok" | "needs_change"; flags: readonly string[]; nowMs: number },
): Promise<ActionResult<null>> {
  if (!canDo(ctx.role, "compliance.review", { owned: false, flags: o.flags, delegations: [] }).ok) {
    return { ok: false, code: "forbidden", message: "Only a compliance reviewer can mark claims." };
  }
  return runAction(db, ctx, {
    name: `compliance.${o.verdict}`,
    idempotencyId: `compliance.${o.verdict}:${o.sequenceId}:${o.contentHash}:${o.nowMs}`,
    allowRoles: [ctx.role],
    input: { contentHash: o.contentHash },
    subject: o.sequenceId,
    run: async () => null,
  });
}
