/**
 * The proof library (BP-18, F-S6-15): an outcome metric, an optional quote and the naming permission
 * the founder recorded (named / logo / anonymized / none) on BP-06's `proof_items`. What a draft may
 * show at each level is BP-06's single permission function (proof-policy, CC-09): no second copy here.
 *
 * Lowering a permission voids drafts written under the higher one: their unsent sequence steps are
 * blocked with the reason "proof_permission_lowered" for the founder to review (once BP-06's
 * account_hypotheses and BP-07's sequence steps exist; dynamic SQL until then, D530).
 */
import type { Db } from "../db/open";
import type { ActionContext, ActionResult } from "../db/action";
import { runAction } from "../db/action";
import { PROOF_PERMISSION, type ProofPermission } from "../contracts/enums";
import { provider } from "../contracts/providers";

export const PROOF_PERMISSIONS: readonly ProofPermission[] = PROOF_PERMISSION;
export const PERMISSION_LABELS: Readonly<Record<string, string>> = {
  named: "Name, logo and quote",
  logo: "Logo and quote, no name in text",
  anonymized: "Quote and number only, no name",
  none: "Not for emails",
};
const RANK: Record<string, number> = { none: 0, anonymized: 1, logo: 2, named: 3 };

export const PROOF_MESSAGES = {
  needPermission: "Pick what emails may show for this customer.",
  needMetric: "Add the outcome in a few words, for example \"cut onboarding from 3 weeks to 1\".",
  notFound: "That proof item isn't in this workspace.",
} as const;

export interface ProofItem {
  id: string;
  customerName: string | null;
  outcomeMetric: string;
  quote: string | null;
  permission: ProofPermission;
}

const trimOrNull = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : null);

/** PROOF.save: a missing permission is refused (never a default). */
export async function saveProof(
  db: Db,
  ctx: ActionContext,
  input: { customerName: string | null; outcomeMetric: string; quote: string | null; permission: string | null; idempotencyId?: string },
): Promise<ActionResult<{ proofId: string }>> {
  return runAction(db, ctx, {
    name: "proof.save",
    idempotencyId: input.idempotencyId ?? `proof.save:${ctx.ws}:${input.outcomeMetric}:${input.permission}`,
    input,
    validate: () => {
      if (!input.permission || !(PROOF_PERMISSIONS as readonly string[]).includes(input.permission)) return PROOF_MESSAGES.needPermission;
      if (!input.outcomeMetric?.trim()) return PROOF_MESSAGES.needMetric;
      return true;
    },
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        "insert into proof_items (workspace_id, customer_name, outcome_metric, quote, permission) values ($1, $2, $3, $4, $5) returning id",
        [ctx.ws, trimOrNull(input.customerName, 300), input.outcomeMetric.trim().slice(0, 500), trimOrNull(input.quote, 2000), input.permission],
      );
      return { proofId: r.rows[0].id };
    },
  });
}

/** PROOF.permission: change the level; lowering it voids drafts that used this proof (F-S6-15). */
export async function setProofPermission(
  db: Db,
  ctx: ActionContext,
  input: { proofId: string; permission: string; nowMs: number },
): Promise<ActionResult<{ from: string; to: string; voided: number }>> {
  return runAction(db, ctx, {
    name: "proof.permission",
    idempotencyId: `proof.permission:${input.proofId}:${input.nowMs}`,
    input,
    subject: input.proofId,
    validate: () => ((PROOF_PERMISSIONS as readonly string[]).includes(input.permission) ? true : PROOF_MESSAGES.needPermission),
    run: async (tx) => {
      const cur = (await tx.query<{ permission: string }>("select permission from proof_items where id = $1 and workspace_id = $2", [input.proofId, ctx.ws])).rows[0];
      if (!cur) throw new Error("proof item not in this workspace");
      await tx.query("update proof_items set permission = $2, updated_at = now() where id = $1", [input.proofId, input.permission]);
      let voided = 0;
      const ready = (await tx.query<{ ok: boolean }>("select to_regclass('sequence_steps') is not null and to_regclass('account_hypotheses') is not null as ok")).rows[0].ok;
      if (RANK[input.permission] < RANK[cur.permission] && ready) {
        const v = await tx.query(
          `update sequence_steps st set status = 'blocked', unusual_reasons = array_append(st.unusual_reasons, 'proof_permission_lowered')
             from sequences s
            where st.sequence_id = s.id and s.workspace_id = $1 and st.status in ('draft','ready','approved','scheduled')
              and exists (select 1 from account_hypotheses h where h.account_id = s.account_id and h.why_you_proof = $2)
           returning st.id`,
          [ctx.ws, input.proofId],
        );
        voided = v.rows.length;
      }
      return { from: cur.permission, to: input.permission, voided };
    },
  });
}

export async function listProof(db: Db, ws: string): Promise<ProofItem[]> {
  const r = await db.query<{ id: string; customer_name: string | null; outcome_metric: string; quote: string | null; permission: ProofPermission }>(
    "select id, customer_name, outcome_metric, quote, permission from proof_items where workspace_id = $1 order by created_at desc, id",
    [ws],
  );
  return r.rows.map((p) => ({ id: p.id, customerName: p.customer_name, outcomeMetric: p.outcome_metric, quote: p.quote, permission: p.permission }));
}

/** How a draft may cite this item, through BP-06's single permission function (CC-09). */
export function draftLine(p: ProofItem): string | null {
  const policy = provider("proof-policy");
  if (!policy.allows(p.permission, "metric")) return null;
  const who = policy.allows(p.permission, "name") && p.customerName ? p.customerName : "A customer";
  const quote = p.quote && policy.allows(p.permission, "quote") ? ` "${p.quote}"` : "";
  return `${who}: ${p.outcomeMetric}.${quote}`;
}
