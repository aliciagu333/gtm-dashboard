/**
 * Drafted sequences in the database (BP-07, DATA_MODEL §3c). saveSequence writes a new version of an
 * account's whole plan through the action wrapper: the live sequence (if any) is superseded, the new
 * one starts as `draft`, each step starts as `draft` with its first body version. Steps become
 * `ready` only after the reviewer and the code checks (the database refuses a body without the
 * footer, GC-F1), and the account enters review only with every step ready (account_review_gaps).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export type StepChannel = "email" | "linkedin_manual" | "linkedin_connect_note" | "linkedin_message";

export interface StepInput {
  personId: string | null;
  stepNo: number;
  dayOffset: number;
  channel: StepChannel;
  subject: string;
  body: string;
  claimIds: string[];
}

export interface SaveSequenceInput {
  accountId: string;
  steps: StepInput[];
  label?: string | null;
  evidenceLevel?: "strong" | "some" | "none" | null;
  skeletonId?: string | null;
  agentRunId?: string | null;
  /** The stage config version the drafts were written under (message_bodies.config_version, D217). */
  configVersion?: number | null;
  idempotencyId?: string;
}

export interface SavedSequence {
  sequenceId: string;
  version: number;
  stepIds: string[];
}

const CHANNELS: StepChannel[] = ["email", "linkedin_manual", "linkedin_connect_note", "linkedin_message"];
const isInt = (n: unknown, min: number) => typeof n === "number" && Number.isInteger(n) && n >= min;

function validate(input: unknown): true | string {
  const i = input as SaveSequenceInput;
  if (!i || typeof i.accountId !== "string" || !Array.isArray(i.steps) || i.steps.length === 0) {
    return "A sequence needs an account and at least one step.";
  }
  for (const s of i.steps) {
    if (!s || !isInt(s.stepNo, 1) || !isInt(s.dayOffset, 0) || !CHANNELS.includes(s.channel)) return "A step's number, day or channel isn't valid.";
    if (typeof s.subject !== "string" || typeof s.body !== "string" || !Array.isArray(s.claimIds)) return "A step's text isn't valid.";
    if (s.personId !== null && typeof s.personId !== "string") return "A step's contact isn't valid.";
  }
  return true;
}

/** Save a new version of an account's sequence (steps as drafts). */
export async function saveSequence(db: Db, ctx: ActionContext, input: SaveSequenceInput): Promise<ActionResult<SavedSequence>> {
  return runAction(db, ctx, {
    name: "sequence.save",
    idempotencyId: input.idempotencyId ?? `sequence.save:${crypto.randomUUID()}`,
    input,
    validate,
    subject: `account:${input.accountId}`,
    run: async (tx) => {
      const acc = await tx.query("select 1 from accounts where id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
      if (acc.rows.length === 0) throw new Error("account not in this workspace");
      const prev = await tx.query<{ v: number }>("select coalesce(max(version), 0)::int as v from sequences where account_id = $1", [input.accountId]);
      const version = Number(prev.rows[0].v) + 1;
      await tx.query(
        "update sequences set status = 'superseded' where account_id = $1 and status not in ('ended','superseded','cancelled')",
        [input.accountId],
      );
      const seq = await tx.query<{ id: string }>(
        `insert into sequences (workspace_id, account_id, version, status, label, evidence_level, skeleton_id, agent_run_id)
         values ($1, $2, $3, 'draft', $4, $5, $6, $7) returning id`,
        [ctx.ws, input.accountId, version, input.label ?? null, input.evidenceLevel ?? null, input.skeletonId ?? null, input.agentRunId ?? null],
      );
      const sequenceId = seq.rows[0].id;
      const stepIds: string[] = [];
      for (const s of input.steps) {
        const step = await tx.query<{ id: string }>(
          `insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key)
           values ($1, $2, $3, $4, $5, $6, 'draft', $7) returning id`,
          [ctx.ws, sequenceId, s.personId, s.stepNo, s.dayOffset, s.channel, `${sequenceId}:${s.personId ?? "-"}:${s.stepNo}:${s.channel}`],
        );
        const stepId = step.rows[0].id;
        stepIds.push(stepId);
        await tx.query(
          `insert into message_bodies (workspace_id, step_id, version, subject, body, author, claim_ids, agent_run_id, config_version)
           values ($1, $2, 1, $3, $4, 'agent', $5, $6, $7)`,
          [ctx.ws, stepId, s.subject, s.body, s.claimIds, input.agentRunId ?? null, input.configVersion ?? null],
        );
      }
      return { sequenceId, version, stepIds };
    },
  });
}
