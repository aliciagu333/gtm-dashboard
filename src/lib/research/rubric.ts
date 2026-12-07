/**
 * The rubric engine (F-S2-16, AI-46, AI-42): "Meets N of 10" is counted by the database view
 * account_fit from criterion checks, never from a number the model reports and never shown as
 * a percentage. A met check counts only with a card (an evidence claim whose quote was found in
 * its stored snapshot) about this account's domain, from a readable, dated source, inside the
 * criterion's freshness window; anything else is stored as unknown.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { recordDiagnostic } from "../db/diagnostics";
import { readActiveConfig } from "../stage/config";
import { CRITERION_STATES, JudgeOutputSchema, type CriterionState } from "./schemas";
import { retierWith } from "./tiers";

type Reader = Pick<PgClient, "query">;

export interface Fit {
  met: number;
  unknown: number;
  notMet: number;
  requiredMet: number;
  requiredTotal: number;
  label: string;
}

/** "Meets 7 of 10", or "Meets 7 of 10 · 2 unknown". Never a percentage (CLAUDE.md fixed rules). */
export function fitLabel(f: { met: number; unknown: number }): string {
  return f.unknown > 0 ? `Meets ${f.met} of 10 · ${f.unknown} unknown` : `Meets ${f.met} of 10`;
}

export async function fitOf(db: Reader, accountId: string): Promise<Fit> {
  const r = await db.query<{ met: number; unknown: number; not_met: number; required_met: number; required_total: number }>(
    "select met, unknown, not_met, required_met, required_total from account_fit where account_id::text = $1",
    [accountId],
  );
  const row = r.rows[0];
  const f = row
    ? { met: Number(row.met), unknown: Number(row.unknown), notMet: Number(row.not_met), requiredMet: Number(row.required_met), requiredTotal: Number(row.required_total) }
    : { met: 0, unknown: 10, notMet: 0, requiredMet: 0, requiredTotal: 0 };
  return { ...f, label: fitLabel(f) };
}

/** The active rubric's criterion ids by position (current stage, newest config version). */
export async function activeCriteria(db: Reader, ws: string): Promise<{ id: string; position: number; label: string; required: boolean; freshnessDays: number }[]> {
  const r = await db.query<{ id: string; position: number; label: string; required: boolean; freshness_days: number }>(
    `select c.id, c.position, c.label, c.required, c.freshness_days
       from agent_configs g
       join workspaces w on w.id = g.workspace_id and w.current_stage = g.stage
       join icp_criteria c on c.rubric_id = g.rubric_id
      where g.workspace_id = $1
        and g.version = (select max(x.version) from agent_configs x where x.workspace_id = g.workspace_id and x.stage = g.stage)
      order by c.position`,
    [ws],
  );
  return r.rows.map((x) => ({ id: x.id, position: Number(x.position), label: x.label, required: x.required, freshnessDays: Number(x.freshness_days) }));
}

interface CardRow {
  id: string;
  published_at: string | Date | null;
}

/** Cards that may back a criterion of this account: same workspace, its domain, quote found, readable and dated source. */
async function validCards(db: Reader, ws: string, domain: string, ids: string[]): Promise<Map<string, CardRow>> {
  const clean = ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (clean.length === 0) return new Map();
  const r = await db.query<CardRow>(
    `select e.id, s.published_at
       from evidence_claims e join sources s on s.id = e.source_id
      where e.workspace_id = $1 and e.id = any($2::uuid[]) and e.subject = $3
        and e.excerpt_found and e.flagged_wrong_at is null and s.outcome = 'ok' and s.published_at is not null`,
    [ws, clean, domain],
  );
  return new Map(r.rows.map((x) => [x.id, x]));
}

/** Upsert one criterion check (agent writes, outside the founder's action wrapper). */
export async function writeCheck(
  tx: PgClient,
  args: { ws: string; accountId: string; criterionId: string; state: CriterionState; claimId: string | null; sourceDate: string | Date | null; regulation?: boolean },
): Promise<void> {
  await tx.query(
    `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, is_regulation, checked_at)
     values ($1, $2, $3, $4, $5, $6, $7, now())
     on conflict (account_id, criterion_id) do update
       set state = excluded.state, claim_id = excluded.claim_id, source_date = excluded.source_date,
           is_regulation = excluded.is_regulation, checked_at = now(),
           override_by = null, override_note = null, override_at = null`,
    [args.ws, args.accountId, args.criterionId, args.state, args.claimId, args.sourceDate, args.regulation ?? false],
  );
}

export type ApplyResult = { ok: true } | { ok: false; reason: string };

/**
 * Validate the judge's raw answer and store it (AI-08/09/10/46, AI-42). A refused answer is
 * logged and writes nothing. A met or not-met without a valid card for THIS account is unknown.
 */
export async function applyModelCriteria(db: Db, args: { ws: string; accountId: string; raw: unknown }): Promise<ApplyResult> {
  const parsed = JudgeOutputSchema.safeParse(args.raw);
  if (!parsed.success) {
    await recordDiagnostic(db.raw, {
      code: "research.judge_output_refused",
      context: { accountId: args.accountId, issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.code}`) },
    });
    return { ok: false, reason: "The research answer didn't pass its checks, so nothing was saved." };
  }
  const acct = await db.query<{ domain_norm: string }>("select domain_norm from accounts where id::text = $1 and workspace_id = $2", [args.accountId, args.ws]);
  const domain = acct.rows[0]?.domain_norm;
  if (!domain) return { ok: false, reason: "That company isn't in your list." };
  const criteria = await activeCriteria(db, args.ws);
  const byPos = new Map(criteria.map((c) => [c.position, c]));
  const cards = await validCards(db, args.ws, domain, parsed.data.results.flatMap((r) => r.card_ids));
  await db.writeInfra(`criteria.apply:${crypto.randomUUID()}`, async (tx) => {
    for (const res of parsed.data.results) {
      const crit = byPos.get(res.criterion);
      if (!crit) continue;
      // The newest valid card backs the state; without one the criterion is unknown (AI-46).
      const card = res.card_ids
        .map((id) => cards.get(id))
        .filter((c): c is CardRow => !!c)
        .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))[0];
      const state: CriterionState = res.state !== "unknown" && card ? res.state : "unknown";
      await writeCheck(tx, {
        ws: args.ws,
        accountId: args.accountId,
        criterionId: crit.id,
        state,
        claimId: state === "unknown" ? null : card!.id,
        sourceDate: state === "unknown" ? null : card!.published_at,
      });
    }
  });
  return { ok: true };
}

export const OVERRIDE_MESSAGES = {
  note: "Write a short note saying why.",
  state: "Pick met, not met or unknown.",
  position: "Pick a criterion from 1 to 10.",
  criterion: "That criterion isn't in the current rubric.",
} as const;

/** CRIT.override: the founder sets a criterion's state with a note (audited). */
export async function overrideCriterion(
  db: Db,
  ctx: ActionContext,
  input: { accountId: string; position: number; state: CriterionState; note: string; idempotencyId: string },
): Promise<ActionResult<{ tier: string }>> {
  const criteria = await activeCriteria(db, ctx.ws);
  const crit = criteria.find((c) => c.position === input.position);
  return runAction(db, ctx, {
    name: "criterion.override",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.accountId,
    validate: () => {
      if (!(CRITERION_STATES as readonly string[]).includes(input.state)) return OVERRIDE_MESSAGES.state;
      if (!Number.isInteger(input.position) || input.position < 1 || input.position > 10) return OVERRIDE_MESSAGES.position;
      if (typeof input.note !== "string" || input.note.trim() === "" || input.note.trim().length > 1000) return OVERRIDE_MESSAGES.note;
      return crit ? true : OVERRIDE_MESSAGES.criterion;
    },
    run: async (tx) => {
      await tx.query(
        `insert into criterion_checks (workspace_id, account_id, criterion_id, state, override_by, override_note, override_at, checked_at)
         values ($1, $2, $3, $4, $5, $6, now(), now())
         on conflict (account_id, criterion_id) do update
           set state = excluded.state, override_by = excluded.override_by, override_note = excluded.override_note,
               override_at = now(), checked_at = now()`,
        [ctx.ws, input.accountId, crit!.id, input.state, ctx.actorId ?? null, input.note.trim()],
      );
      return { tier: await retierWith(tx, ctx.ws, input.accountId) };
    },
  });
}
