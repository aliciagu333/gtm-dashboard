/**
 * The win/loss call prompt (BP-27, F-S6-16, D603). Every decided deal gets one record: shown on the
 * deal at decision and again at day 14, auto-marked "skipped" at day 30. The check runs when the
 * app opens, so a laptop closed for a month shows "skipped" at the next open. Five questions (AG-20
 * PLAYBOOK). Answers change nothing until the founder confirms them; a confirmed "what nearly
 * stopped it" becomes one objection row, and a suggested ICP change only opens BP-04b's rubric
 * editor filled in: the criteria change only when the Owner saves there (a new config version).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { readActiveConfig } from "../stage/config";
import type { DefaultsEdit } from "../stage/validate";

type Reader = Pick<PgClient, "query">;
const DAY_MS = 86_400_000;
export const WINLOSS_DUE_DAYS = 30;
export const WINLOSS_REMIND_DAYS = 14;

export const WINLOSS_QUESTIONS = [
  { key: "why_now", text: "Why now? What made them decide at this time?" },
  { key: "alternatives", text: "What alternatives did they consider?" },
  { key: "nearly_stopped", text: "What nearly stopped it?" },
  { key: "who_else", text: "Who else was involved?" },
  { key: "proof_mattered", text: "What proof mattered most?" },
] as const;
export type WinLossKey = (typeof WINLOSS_QUESTIONS)[number]["key"];
export type WinLossStatus = "pending" | "answered" | "confirmed" | "skipped";

export const WINLOSS_MESSAGES = {
  empty: "Answer at least one question, or press Skip.",
  tooLong: "Keep each answer under 1,000 characters.",
  closed: "This win/loss record is already closed.",
  notAnswered: "Answer the questions before you confirm.",
  missing: "This deal has no win/loss record yet.",
  confirmed: "Win/loss confirmed. The objection log is updated.",
  skipped: "Win/loss skipped.",
} as const;

export interface IcpSuggestion {
  edit: DefaultsEdit;
  text: string;
}
export interface WinLoss {
  dealId: string;
  status: WinLossStatus;
  answers: Partial<Record<WinLossKey, string>>;
  dueAtMs: number;
  closedAtMs: number;
  result: "won" | "lost";
  suggestion: IcpSuggestion | null;
}

/** At app open: one record per decided deal, and records past day 30 marked skipped. */
export async function runWinLossAtOpen(db: Db, ws: string, nowMs: number): Promise<{ created: number; skipped: number }> {
  const out = await db.writeInfra(`winloss.open:${ws}:${nowMs}`, async (tx) => {
    const c = await tx.query(
      `insert into winloss_records (workspace_id, deal_id, status, due_at)
       select d.workspace_id, d.id, 'pending', coalesce(d.closed_at, d.updated_at) + interval '${WINLOSS_DUE_DAYS} days'
         from deals d
        where d.workspace_id = $1 and d.stage in ('won','lost')
          and not exists (select 1 from winloss_records w where w.deal_id = d.id)
       on conflict (deal_id) do nothing returning id`,
      [ws],
    );
    const s = await tx.query(
      `update winloss_records set status = 'skipped', skipped_at = to_timestamp($2::double precision / 1000), updated_at = now()
        where workspace_id = $1 and status = 'pending' and due_at <= to_timestamp($2::double precision / 1000) returning id`,
      [ws, nowMs],
    );
    return { created: c.rows.length, skipped: s.rows.length };
  });
  return out.result ?? { created: 0, skipped: 0 };
}

interface Row {
  status: WinLossStatus;
  answers: Partial<Record<WinLossKey, string>>;
  due_ms: number;
  closed_ms: number;
  stage: "won" | "lost";
  account_id: string;
}

async function rowOf(db: Reader, ws: string, dealId: string): Promise<Row | null> {
  const r = await db.query<Row>(
    `select w.status, w.answers, (extract(epoch from w.due_at) * 1000)::bigint as due_ms,
            (extract(epoch from coalesce(d.closed_at, d.updated_at)) * 1000)::bigint as closed_ms, d.stage, d.account_id
       from winloss_records w join deals d on d.id = w.deal_id where w.workspace_id = $1 and w.deal_id = $2`,
    [ws, dealId],
  );
  return r.rows[0] ?? null;
}

/** Shown at decision, again from day 14, never after day 30 or once answered, confirmed or skipped. */
export async function winLossPrompt(db: Reader, ws: string, dealId: string, nowMs: number): Promise<{ show: boolean; when: "decision" | "day_14" | null }> {
  const w = await rowOf(db, ws, dealId);
  if (!w || w.status !== "pending" || nowMs >= Number(w.due_ms)) return { show: false, when: null };
  return { show: true, when: nowMs - Number(w.closed_ms) >= WINLOSS_REMIND_DAYS * DAY_MS ? "day_14" : "decision" };
}

/** A won deal decided after a timing trigger suggests making the trigger criterion required (D609). */
async function suggestionFor(db: Reader, ws: string, w: Row): Promise<IcpSuggestion | null> {
  if (w.status !== "confirmed" || w.stage !== "won" || !w.answers.why_now?.trim()) return null;
  const cfg = await readActiveConfig(db, ws);
  const trigger = cfg?.criteria.find((c) => /trigger/i.test(c.label) && !c.required);
  if (!trigger) return null;
  return {
    edit: { kind: "criterion", position: trigger.position, required: true },
    text: `This deal was won for a timing reason ("${w.answers.why_now.trim().slice(0, 120)}"). Make "${trigger.label}" required?`,
  };
}

export async function getWinLoss(db: Reader, ws: string, dealId: string): Promise<WinLoss> {
  const w = await rowOf(db, ws, dealId);
  if (!w) throw new Error(WINLOSS_MESSAGES.missing);
  return {
    dealId,
    status: w.status,
    answers: w.answers ?? {},
    dueAtMs: Number(w.due_ms),
    closedAtMs: Number(w.closed_ms),
    result: w.stage,
    suggestion: await suggestionFor(db, ws, w),
  };
}

/** Decided deals with their win/loss record, newest first (the Pipeline view). */
export async function listWinLoss(db: Reader, ws: string): Promise<Array<WinLoss & { company: string }>> {
  const r = await db.query<{ deal_id: string; company: string }>(
    `select w.deal_id, a.name as company from winloss_records w join deals d on d.id = w.deal_id join accounts a on a.id = d.account_id
      where w.workspace_id = $1 order by coalesce(d.closed_at, d.updated_at) desc limit 20`,
    [ws],
  );
  const out: Array<WinLoss & { company: string }> = [];
  for (const x of r.rows) out.push({ ...(await getWinLoss(db, ws, x.deal_id)), company: x.company });
  return out;
}

function checkAnswers(a: unknown): true | string {
  if (!a || typeof a !== "object") return WINLOSS_MESSAGES.empty;
  const keys = WINLOSS_QUESTIONS.map((q) => q.key as string);
  let any = false;
  for (const [k, v] of Object.entries(a as Record<string, unknown>)) {
    if (!keys.includes(k) || typeof v !== "string") return WINLOSS_MESSAGES.empty;
    if (v.length > 1000) return WINLOSS_MESSAGES.tooLong;
    if (v.trim()) any = true;
  }
  return any ? true : WINLOSS_MESSAGES.empty;
}

/** WINLOSS.answer (answers saved; nothing else changes until Confirm). */
export async function answerWinLoss(
  db: Db,
  ctx: ActionContext,
  input: { dealId: string; answers: Partial<Record<WinLossKey, string>>; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ status: WinLossStatus }>> {
  const w = await rowOf(db, ctx.ws, input.dealId);
  return runAction(db, ctx, {
    name: "winloss.answer",
    idempotencyId: input.idempotencyId,
    input: input.answers,
    subject: input.dealId,
    validate: (a) => (!w ? WINLOSS_MESSAGES.missing : w.status === "confirmed" ? WINLOSS_MESSAGES.closed : checkAnswers(a)),
    run: async (tx) => {
      const clean = Object.fromEntries(Object.entries(input.answers).map(([k, v]) => [k, (v ?? "").trim()]).filter(([, v]) => v));
      await tx.query(
        `update winloss_records set answers = $3::jsonb, status = 'answered', answered_at = to_timestamp($4::double precision / 1000), updated_at = now()
          where workspace_id = $1 and deal_id = $2 and status <> 'confirmed'`,
        [ctx.ws, input.dealId, JSON.stringify(clean), input.nowMs],
      );
      return { status: "answered" as const };
    },
  });
}

/** WINLOSS.answer → Confirm: the objection row (once) from "what nearly stopped it". */
export async function confirmWinLoss(db: Db, ctx: ActionContext, input: { dealId: string; idempotencyId: string; nowMs: number }): Promise<ActionResult<{ status: WinLossStatus }>> {
  const w = await rowOf(db, ctx.ws, input.dealId);
  return runAction(db, ctx, {
    name: "winloss.confirm",
    idempotencyId: input.idempotencyId,
    input: input.dealId,
    subject: input.dealId,
    validate: () => (!w ? WINLOSS_MESSAGES.missing : w.status === "answered" || w.status === "confirmed" ? true : WINLOSS_MESSAGES.notAnswered),
    run: async (tx) => {
      const cur = await tx.query<{ status: WinLossStatus; answers: Partial<Record<WinLossKey, string>> }>(
        "select status, answers from winloss_records where workspace_id = $1 and deal_id = $2 for update",
        [ctx.ws, input.dealId],
      );
      const rec = cur.rows[0];
      if (!rec || rec.status === "confirmed") return { status: "confirmed" as const };
      await tx.query(
        "update winloss_records set status = 'confirmed', confirmed_at = to_timestamp($3::double precision / 1000), updated_at = now() where workspace_id = $1 and deal_id = $2",
        [ctx.ws, input.dealId, input.nowMs],
      );
      const text = rec.answers.nearly_stopped?.trim();
      if (text) {
        await tx.query(
          `insert into objections (workspace_id, account_id, deal_id, text, source, confirmed_at)
           values ($1, $2, $3, $4, 'winloss', to_timestamp($5::double precision / 1000))
           on conflict (workspace_id, deal_id, source, lower(btrim(text))) where deal_id is not null do nothing`,
          [ctx.ws, w!.account_id, input.dealId, text.slice(0, 500), input.nowMs],
        );
      }
      return { status: "confirmed" as const };
    },
  });
}

/** WINLOSS.answer → Skip. */
export async function skipWinLoss(db: Db, ctx: ActionContext, input: { dealId: string; idempotencyId: string; nowMs: number }): Promise<ActionResult<{ status: WinLossStatus }>> {
  const w = await rowOf(db, ctx.ws, input.dealId);
  return runAction(db, ctx, {
    name: "winloss.skip",
    idempotencyId: input.idempotencyId,
    input: input.dealId,
    subject: input.dealId,
    validate: () => (!w ? WINLOSS_MESSAGES.missing : w.status === "confirmed" ? WINLOSS_MESSAGES.closed : true),
    run: async (tx) => {
      await tx.query(
        "update winloss_records set status = 'skipped', skipped_at = to_timestamp($3::double precision / 1000), updated_at = now() where workspace_id = $1 and deal_id = $2 and status <> 'confirmed'",
        [ctx.ws, input.dealId, input.nowMs],
      );
      return { status: "skipped" as const };
    },
  });
}

/** WINLOSS.icp: where BP-04b's rubric editor opens with the change filled in. Writes nothing. */
export async function applyWinLossToIcp(db: Reader, ctx: ActionContext, input: { dealId: string }): Promise<{ route: string; edit: DefaultsEdit }> {
  const w = await getWinLoss(db, ctx.ws, input.dealId);
  if (!w.suggestion) throw new Error("No ICP change is suggested for this deal.");
  return { route: `/settings?icp=${encodeURIComponent(JSON.stringify(w.suggestion.edit))}`, edit: w.suggestion.edit };
}
