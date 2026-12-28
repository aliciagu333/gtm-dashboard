/**
 * Agent questions to the founder (AGENTS §3.13, agent_questions). When an agent is unsure it
 * opens a question with a safe default that is applied if the founder doesn't answer in time.
 * The safe default is NEVER a send (the whole product routes every send through explicit human
 * approval) — assertSafeDefaultNotSend enforces this in code before anything is stored.
 */
import type { Db } from "../db/open";

/** Thrown when a question's safe default would be a send action. */
export class SendDefaultError extends Error {
  constructor() {
    super("A question's safe default can never be a send (it is applied without the founder).");
    this.name = "SendDefaultError";
  }
}

const SEND_RE = /\bsend\b|\bemail now\b|\bmessage now\b/i;

export function assertSafeDefaultNotSend(safeDefault: string): void {
  if (SEND_RE.test(safeDefault)) throw new SendDefaultError();
}

export interface QuestionOption {
  id: string;
  label: string;
}

export interface OpenQuestionArgs {
  ws: string;
  question: string;
  options: QuestionOption[];
  safeDefault: string;
  expiresAtMs: number;
  unlocks?: string;
}

// All writes route through writeInfra (BR-3): exactly-once, no founder change-counter bump.
export async function openQuestion(db: Db, args: OpenQuestionArgs): Promise<{ id: string }> {
  assertSafeDefaultNotSend(args.safeDefault);
  const id = crypto.randomUUID();
  await db.writeInfra(`open-question:${id}`, async (tx) => {
    await tx.query(
      `insert into agent_questions (id, workspace_id, question, options, safe_default, expires_at, unlocks)
         values ($1,$2,$3,$4::jsonb,$5,to_timestamp($6 / 1000.0),$7)`,
      [id, args.ws, args.question, JSON.stringify(args.options), args.safeDefault, args.expiresAtMs, args.unlocks ?? null],
    );
  });
  return { id };
}

export async function answerQuestion(db: Db, args: { ws: string; id: string; choice: string }): Promise<{ ok: boolean }> {
  // A decision by the founder: it counts as a change, so it is backed up (D272).
  const res = await db.writeOnce(`answer:${args.id}:${crypto.randomUUID()}`, async (tx) => {
    const r = await tx.query<{ id: string }>(
      "update agent_questions set status = 'answered', answer = $3 where id = $1 and workspace_id = $2 and status = 'open' returning id",
      [args.id, args.ws, args.choice],
    );
    return r.rows.length > 0;
  });
  return { ok: res.result ?? false };
}

/** Expire open questions past their deadline, applying each one's safe default as the answer. */
export async function expireQuestions(db: Db, nowMs: number): Promise<{ expired: number }> {
  const res = await db.writeInfra(`expire:${crypto.randomUUID()}`, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `update agent_questions set status = 'expired', answer = safe_default
         where status = 'open' and expires_at < to_timestamp($1 / 1000.0)
       returning id`,
      [nowMs],
    );
    return r.rows.length;
  });
  return { expired: res.result ?? 0 };
}
