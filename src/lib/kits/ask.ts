/**
 * Ask the kit (F-S6-12, D604; KIT.ask is Tier 1). The founder asks a question about a meeting; the
 * answer is built only from typed, already-quarantined facts: the account's evidence claims, the
 * kit's own cited items and the founder's confirmed outcomes. Raw page text and reply bodies never
 * reach the model, and the model call holds no tool at all, so never a send tool (AI-73). Each
 * question is a run (agent_runs) reserved under the daily cost cap (BP-03d) and refused with the
 * reason when over it. An answer counts only if it cites at least one of the claims it was given;
 * otherwise the founder sees "I can't answer that from your sources".
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { assertNoSendTool, type CallModelDeps, type CallModelRequest } from "../ai/client";
import { modelForTier } from "../ai/registry";
import { startRun, finishRun } from "../ai/runlog";
import { callModelWithBudget } from "../cost/guarded";
import { budgetStatus } from "../cost/reservation";

export const CANT_ANSWER = "I can't answer that from your sources";
export const ASK_PROMPT_VERSION = "ask_kit.v1";
export const ASK_SCHEMA = "ask_kit";
export const ASK_MAX_TOKENS = 600;
export const ASK_MAX_CHARS = 500;
export const ASK_MESSAGES = {
  empty: "Type a question about this meeting.",
  tooLong: `Keep the question under ${ASK_MAX_CHARS} characters.`,
  noKit: "That kit isn't in this workspace.",
  failed: "The answer couldn't be made this time. Try again.",
} as const;

export interface AskSource {
  claimId: string;
  url: string | null;
  label: string;
}
export interface AskAnswer {
  answer: string;
  sources: AskSource[];
  answered: boolean;
  runId: string;
}

const SYSTEM = [
  "You answer a founder's question before a sales meeting.",
  "Use only the numbered facts given. Cite the ids of the claims your answer rests on.",
  "If the facts do not answer the question, answer null with no claim ids. Never guess.",
  'Answer with JSON only: {"answer": "..." or null, "claim_ids": ["<claim id>"]}.',
].join(" ");

interface Facts {
  claims: Array<{ id: string; text: string; url: string | null }>;
  kitLines: string[];
  outcomeLines: string[];
}

async function factsFor(db: Db, ws: string, kitId: string): Promise<Facts | null> {
  const k = await db.query<{ meeting_id: string; account_id: string | null; domain: string | null; content: { sections?: Array<{ title?: string; key: string; items?: Array<{ text: string }> }> } }>(
    `select k.meeting_id, m.account_id, a.domain_norm as domain, k.content
       from meeting_kits k join meetings m on m.id = k.meeting_id left join accounts a on a.id = m.account_id
      where k.id = $1 and k.workspace_id = $2`,
    [kitId, ws],
  );
  const row = k.rows[0];
  if (!row) return null;
  // Typed facts only: evidence claims (quarantined at capture), never sources.snapshot_text or reply bodies.
  const claims = row.domain
    ? (
        await db.query<{ id: string; text: string; url: string | null }>(
          `select c.id, c.claim_text as text, s.url from evidence_claims c left join sources s on s.id = c.source_id
            where c.workspace_id = $1 and c.subject = $2 and c.flagged_wrong_at is null
            order by c.created_at desc limit 30`,
          [ws, row.domain],
        )
      ).rows
    : [];
  const raw = row.content?.sections ?? [];
  const sections = Array.isArray(raw) ? raw : Object.entries(raw as Record<string, Array<{ text: string }>>).map(([key, items]) => ({ key, title: undefined, items }));
  const kitLines = sections.flatMap((s) => (Array.isArray(s.items) ? s.items : []).map((i) => `${s.title ?? s.key}: ${i.text}`)).slice(0, 40);
  const outcomeLines = row.account_id
    ? (
        await db.query<{ next_step: string | null; next_step_date: string | null; objections: string[] | null }>(
          `select o.next_step, o.next_step_date::text, o.objections from meeting_outcomes o join meetings m on m.id = o.meeting_id
            where m.workspace_id = $1 and m.account_id = $2 and o.confirmed order by m.starts_at desc limit 10`,
          [ws, row.account_id],
        )
      ).rows.flatMap((o) => [
        ...(o.next_step ? [`Agreed next step: ${o.next_step}${o.next_step_date ? ` on ${o.next_step_date}` : ""}`] : []),
        ...(o.objections ?? []).map((x) => `Objection raised: ${x}`),
      ])
    : [];
  return { claims, kitLines, outcomeLines };
}

function promptFor(question: string, f: Facts): string {
  return [
    "Claims (cite these ids):",
    f.claims.map((c) => `[${c.id}] ${c.text}`).join("\n") || "(none)",
    "Kit notes (already sourced):",
    f.kitLines.join("\n") || "(none)",
    "Confirmed meeting outcomes:",
    f.outcomeLines.join("\n") || "(none)",
    `Question: ${question}`,
  ].join("\n\n");
}

function parse(text: string | null): { answer: string | null; claimIds: string[] } {
  if (!text) return { answer: null, claimIds: [] };
  try {
    const v = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "")) as { answer?: unknown; claim_ids?: unknown };
    const answer = typeof v.answer === "string" && v.answer.trim() ? v.answer.trim().slice(0, 1000) : null;
    const claimIds = Array.isArray(v.claim_ids) ? v.claim_ids.filter((x): x is string => typeof x === "string") : [];
    return { answer, claimIds };
  } catch {
    return { answer: null, claimIds: [] };
  }
}

/** KIT.ask: one question, one budgeted run, one kit_questions row. */
export async function askKit(
  db: Db,
  ctx: ActionContext,
  input: { kitId: string; question: string; ai: CallModelDeps; nowMs: number; idempotencyId: string; zone?: string },
): Promise<ActionResult<AskAnswer>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const question = typeof input.question === "string" ? input.question.trim() : "";
  if (!question) return { ok: false, code: "invalid", message: ASK_MESSAGES.empty };
  if (question.length > ASK_MAX_CHARS) return { ok: false, code: "invalid", message: ASK_MESSAGES.tooLong };
  const facts = await factsFor(db, ctx.ws, input.kitId);
  if (!facts) return { ok: false, code: "invalid", message: ASK_MESSAGES.noKit };

  // Over the daily cap: refused with the reason before any run or model call (AI-21).
  const zone = input.zone ?? "UTC";
  const st = await budgetStatus(db, ctx.ws, { nowMs: input.nowMs, zone });
  if (st.researchPaused || st.spendPaused) return { ok: false, code: "invalid", message: st.message ?? ASK_MESSAGES.failed };

  const req: CallModelRequest = {
    tier: "small",
    system: SYSTEM,
    messages: [{ role: "user", content: promptFor(question, facts) }],
    maxTokens: ASK_MAX_TOKENS,
    schemaName: ASK_SCHEMA,
  };
  assertNoSendTool(req.tools); // AI-73: this call carries no tools at all.
  const model = modelForTier("small").id;
  const { runId } = await startRun(db, { ws: ctx.ws, jobType: "ask_kit", model, promptVersion: ASK_PROMPT_VERSION });
  const result = await callModelWithBudget(req, { ...input.ai, db, ws: ctx.ws, kind: "research", zone, runId });
  await finishRun(db, runId, { result, input: { question }, output: result.text });
  if (result.errorCode === "cost_cap" || result.errorCode === "spend_paused") {
    return { ok: false, code: "invalid", message: result.message ?? ASK_MESSAGES.failed };
  }
  if (result.outcome !== "ok") return { ok: false, code: "invalid", message: ASK_MESSAGES.failed };

  const parsed = parse(result.text);
  const byId = new Map(facts.claims.map((c) => [c.id, c]));
  const cited = [...new Set(parsed.claimIds)].filter((id) => byId.has(id));
  const answered = parsed.answer !== null && cited.length > 0;
  const out: AskAnswer = {
    answer: answered ? parsed.answer! : CANT_ANSWER,
    sources: answered ? cited.map((id) => ({ claimId: id, url: byId.get(id)!.url, label: byId.get(id)!.text })) : [],
    answered,
    runId,
  };
  const saved = await runAction(db, ctx, {
    name: "kit.ask",
    idempotencyId: input.idempotencyId,
    input: question,
    subject: input.kitId,
    run: async (tx) => {
      await tx.query(
        "insert into kit_questions (workspace_id, kit_id, question, answer, claim_ids, unanswerable, run_id) values ($1, $2, $3, $4, $5::uuid[], $6, $7)",
        [ctx.ws, input.kitId, question, out.answer, answered ? cited : [], !answered, runId],
      );
      return out;
    },
  });
  return saved;
}

/** The questions asked on a kit, newest first. */
export async function listKitQuestions(db: Db, ws: string, kitId: string): Promise<Array<{ question: string; answer: string; unanswerable: boolean }>> {
  const r = await db.query<{ question: string; answer: string | null; unanswerable: boolean }>(
    "select question, answer, unanswerable from kit_questions where workspace_id = $1 and kit_id = $2 order by created_at desc limit 20",
    [ws, kitId],
  );
  return r.rows.map((x) => ({ question: x.question, answer: x.answer ?? CANT_ANSWER, unanswerable: x.unanswerable }));
}
