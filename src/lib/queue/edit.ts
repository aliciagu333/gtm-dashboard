/**
 * DECK.edit and DECK.regenerate (BP-08 over BP-07's drafts). An edit saves a new body version and
 * sends the step back for checks, so any approval on the old text no longer holds (Tier 1: an edit
 * voids approval). Regenerate writes new versions for the whole sequence and the card returns to
 * "Needs review"; over today's cost cap it is refused with the reason.
 */
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import { saveDraftEdit, regenerate, type RegenerateInput } from "../drafts/actions";

export type EditResult = { ok: true; version: number } | { ok: false; code: string; message: string };

export async function editStep(db: Db, ctx: ActionContext, input: { stepId: string; body: string }): Promise<EditResult> {
  const r = await saveDraftEdit(db, ctx, input);
  if (!r.ok) return r;
  // An approval belongs to the text it approved: the edited step went back to draft (BP-07), and
  // BP-09's approvals key on the content hash, so the old approval no longer matches.
  return { ok: true, version: r.version };
}

export async function regenerateStep(db: Db, ctx: ActionContext, input: RegenerateInput): Promise<{ ok: true } | { ok: false; message: string }> {
  const r = await regenerate(db, ctx, input);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}
