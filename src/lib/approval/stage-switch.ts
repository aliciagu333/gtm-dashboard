/**
 * BP-09 stage switch (D104, AGENTS §6): after the founder's stage changes, each active approved
 * account gets one "Keep or redraft for {stage}?" question. Approved text keeps going unchanged;
 * Keep changes nothing; Redraft writes a new draft whose unsent steps need the Owner's approval
 * again (the database voids the old approval on the content change, GC-A2). Expired = keep.
 */
import type { Db } from "../db/open";
import type { AgentCall } from "../agents/writer";
import { openQuestion, answerQuestion } from "../jobs/questions";
import { regenerate } from "../drafts/actions";
import type { ApprovalCtx } from "./approve";

export type CompanyStage = "pre_seed" | "seed" | "series_a_plus";
export const STAGE_LABELS: Record<CompanyStage, string> = { pre_seed: "Pre-seed", seed: "Seed", series_a_plus: "Series A+" };
const QUESTION_DAYS = 7;

/** One open question per active approved account; asking again adds none. */
export async function askKeepOrRedraft(db: Db, input: { ws: string; stage: CompanyStage; nowMs: number }): Promise<{ asked: number }> {
  const label = STAGE_LABELS[input.stage];
  if (!label) return { asked: 0 };
  const accts = await db.query<{ id: string; name: string }>(
    `select distinct a.id, a.name from accounts a
       join sequences s on s.account_id = a.id
       join approvals ap on ap.subject_type = 'sequence' and ap.subject_id = s.id and ap.undone_at is null
      where a.workspace_id = $1 and a.status in ('approved','in_sequence')
        and not exists (select 1 from agent_questions q where q.workspace_id = $1 and q.unlocks = a.id::text and q.status = 'open')
      order by a.name, a.id`,
    [input.ws],
  );
  for (const a of accts.rows) {
    await openQuestion(db, {
      ws: input.ws,
      question: `Keep or redraft for ${label}? ${a.name}'s approved emails keep going as they are unless you redraft.`,
      options: [
        { id: "keep", label: "Keep" },
        { id: "redraft", label: `Redraft for ${label}` },
      ],
      safeDefault: "keep",
      expiresAtMs: input.nowMs + QUESTION_DAYS * 86_400_000,
      unlocks: a.id,
    });
  }
  return { asked: accts.rows.length };
}

export type KeepOrRedraftResult = { ok: true } | { ok: false; code: "forbidden" | "not_found" | "redraft_failed"; message: string };

export async function answerKeepOrRedraft(
  db: Db,
  ctx: ApprovalCtx,
  input: { questionId: string; choice: "keep" | "redraft"; call?: AgentCall; nowMs: number },
): Promise<KeepOrRedraftResult> {
  if (ctx.role !== "owner" || ctx.actorKind !== "user") return { ok: false, code: "forbidden", message: "Only the workspace Owner can answer this." };
  const q = await db.query<{ unlocks: string | null }>("select unlocks from agent_questions where id::text = $1 and workspace_id = $2 and status = 'open'", [String(input.questionId), ctx.ws]);
  const accountId = q.rows[0]?.unlocks;
  if (!accountId) return { ok: false, code: "not_found", message: "This question is already answered." };
  if (input.choice === "redraft") {
    if (!input.call) return { ok: false, code: "redraft_failed", message: "Redraft needs your AI key." };
    const r = await regenerate(db, ctx, { accountId, call: input.call, nowMs: input.nowMs });
    if (!r.ok) return { ok: false, code: "redraft_failed", message: r.message };
  } else if (input.choice !== "keep") {
    return { ok: false, code: "not_found", message: "Pick Keep or Redraft." };
  }
  await answerQuestion(db, { ws: ctx.ws, id: String(input.questionId), choice: input.choice });
  return { ok: true };
}
