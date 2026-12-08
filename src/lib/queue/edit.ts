/**
 * DECK.edit and DECK.regenerate (BP-08 over BP-07's drafts). An edit saves a new body version and
 * sends the step back for checks, so any approval on the old text no longer holds (Tier 1: an edit
 * voids approval). Regenerate writes new versions for the whole sequence and the card returns to
 * "Needs review"; over today's cost cap it is refused with the reason.
 */
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import { runAction } from "../db/action";
import { saveDraftEdit, regenerate, type RegenerateInput } from "../drafts/actions";

export type EditResult = { ok: true; version: number } | { ok: false; code: string; message: string };

export async function editStep(db: Db, ctx: ActionContext, input: { stepId: string; body: string }): Promise<EditResult> {
  const r = await saveDraftEdit(db, ctx, input);
  if (!r.ok) return r;
  await ownerEditReady(db, ctx, input.stepId);
  // An approval belongs to the text it approved: the edited step went back to draft (BP-07), and
  // BP-09's approvals key on the content hash, so the old approval no longer matches.
  return { ok: true, version: r.version };
}

export async function regenerateStep(db: Db, ctx: ActionContext, input: RegenerateInput): Promise<{ ok: true } | { ok: false; message: string }> {
  const r = await regenerate(db, ctx, input);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}

/**
 * BP-09 (D412): the Owner's own edit is the Owner's review. BP-07 sends an edited step back to
 * draft; when the new text still passes the database's ready checks (footer, GC-F1) it is ready
 * again at the new sequence version, so the card reads "Needs review" and can be approved as
 * version n+1. A step that fails the checks stays draft. After an approval the database has
 * already voided it and blocked the unsent steps (GC-A2); those stay blocked until re-approval.
 */
async function ownerEditReady(db: Db, ctx: ActionContext, stepId: string): Promise<void> {
  try {
    await runAction(db, ctx, {
      name: "draft.edit.ready",
      idempotencyId: `draft.edit.ready:${crypto.randomUUID()}`,
      subject: `step:${stepId}`,
      run: async (tx) => {
        await tx.query(
          `update sequence_steps st set status = 'ready'
            where st.id = $1 and st.status = 'draft'
              and (select author from message_bodies m where m.step_id = st.id order by m.version desc, m.created_at desc, m.id desc limit 1) = 'owner'`,
          [stepId],
        );
      },
    });
  } catch {
    // The new text fails a ready check (e.g. the footer was removed): the step stays a draft.
  }
}
