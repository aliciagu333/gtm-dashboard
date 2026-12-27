/**
 * The after-call outcome card (F-S6-06, SCREENS_SPEC §5): agent 17 prefills it from the founder's
 * notes or a pasted transcript, read through the quarantine (QX kind meeting_notes, D522), and
 * one step confirms it. Rules:
 * - The pasted text is untrusted: only QX facts (field, short value, verbatim quote) reach agent 17.
 *   The raw text stays on this device in meeting_outcomes.notes (DB-22).
 * - A prefill never overwrites a field the founder edited, nor a confirmed outcome.
 * - Confirm needs a next step with its date, or a close reason; at pre-seed a ladder rung (or none).
 * - Only a confirmed outcome feeds learning (events-append) and moves the account (D169, D520):
 *   qualified → opportunity plus one deal at stage qualified; a close reason and no qualification →
 *   lost with the reason; otherwise it stays in meeting.
 * - Confirm puts a follow-up draft up for the founder's review; nothing is sent (drafts only).
 */
import type { Db } from "../db/open";
import type { ActionContext, ActionResult } from "../db/action";
import { runAction } from "../db/action";
import type { CallModelRequest } from "../ai/client";
import type { ModelResult } from "../ai/types";
import type { Quarantine, QxFact } from "../contracts/qx";
import { provider, NotBuiltError } from "../contracts/providers";
import type { EventType } from "../contracts/events";
import { isRung, RUNG_LABELS } from "./ladder";
import { isoAt } from "../clock";
import { QUALIFICATION_KEYS, type QualificationField } from "./kit";

export const STAGES_REACHED = ["discovery", "demo", "evaluation", "proposal"] as const;
export type StageReached = (typeof STAGES_REACHED)[number];
export const CLOSE_REASONS = {
  no_budget: "No budget",
  no_need: "No real need",
  bad_timing: "Bad timing",
  chose_other: "Chose another option",
  no_decision: "No decision",
  not_a_fit: "Not a fit",
  other: "Other",
} as const;
export type CloseReason = keyof typeof CLOSE_REASONS;

export const OUTCOME_MESSAGES = {
  empty: "Paste some notes first.",
  unreadable: "These notes couldn't be read. Fill in the card yourself.",
  needNext: "Add a next step with its date, or a close reason.",
  needRung: "Pick a ladder rung, or None this time.",
  notYet: "This meeting hasn't happened yet.",
  gone: "This meeting was cancelled.",
  notFound: "That meeting isn't in this workspace.",
  confirmed: "Outcome saved. A follow-up draft is waiting for your review.",
} as const;

export const EDITABLE_FIELDS = ["stageReached", "nextStep", "nextStepDate", "ladderRung", "closeReason", "qualified"] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];
const COLUMN: Record<EditableField, string> = {
  stageReached: "stage_reached",
  nextStep: "next_step",
  nextStepDate: "next_step_date",
  ladderRung: "ladder_rung",
  closeReason: "close_reason",
  qualified: "qualified",
};

export interface Outcome {
  meetingId: string;
  confirmed: boolean;
  stageReached: StageReached | null;
  qualified: boolean;
  qualification: Partial<Record<QualificationField, "known" | "unknown">>;
  nextStep: string | null;
  nextStepDate: string | null;
  ladderRung: string | null;
  closeReason: CloseReason | null;
  objections: string[];
  editedFields: string[];
  editHistory: Array<{ field: string; from: unknown; to: unknown; at: string }>;
  kitVersion: number | null;
  followupDraft: string | null;
  followupStatus: string | null;
  hasNotes: boolean;
}

export interface PrefillDeps {
  qx: Quarantine;
  model: (req: CallModelRequest) => Promise<ModelResult>;
  nowMs: number;
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const short = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

interface MeetingInfo {
  id: string;
  account_id: string | null;
  status: string;
  starts_ms: number;
  current_stage: string | null;
}

async function meetingInfo(db: Db | { query: Db["query"] }, ws: string, meetingId: string): Promise<MeetingInfo | null> {
  const r = await db.query<MeetingInfo>(
    `select m.id, m.account_id, m.status, (extract(epoch from m.starts_at) * 1000)::bigint as starts_ms, w.current_stage
       from meetings m join workspaces w on w.id = m.workspace_id where m.id = $1 and m.workspace_id = $2`,
    [meetingId, ws],
  );
  const m = r.rows[0];
  return m ? { ...m, starts_ms: Number(m.starts_ms) } : null;
}

/** The prefill agent's answer from QX facts only (AGENTS §2 row 17). */
const PREFILL_SYSTEM = [
  "You fill in a sales meeting's outcome card from facts already extracted from the founder's notes.",
  "Use only the facts given. Unknown stays null. Never a score or a percentage.",
  `Answer with JSON only: {"stage_reached": ${JSON.stringify(STAGES_REACHED.join("|"))} or null, "next_step": "..." or null, "next_step_date": "YYYY-MM-DD" or null, "ladder_rung": "none|user_call|intro|artifact|design_partner|paid_pilot" or null, "objections": ["..."], "qualification": {${QUALIFICATION_KEYS.map((k) => `"${k}": "known|unknown"`).join(", ")}}, "qualified": true|false}.`,
].join(" ");

interface Prefill {
  stageReached: StageReached | null;
  nextStep: string | null;
  nextStepDate: string | null;
  ladderRung: string | null;
  objections: string[];
  qualification: Partial<Record<QualificationField, "known" | "unknown">>;
  qualified: boolean;
}

/** Code fallback (and validator): map QX facts straight onto the card. */
export function prefillFromFacts(facts: readonly QxFact[]): Prefill {
  const first = (f: string) => facts.find((x) => x.field === f)?.value ?? null;
  const stage = first("stage_reached");
  const qualification = Object.fromEntries(QUALIFICATION_KEYS.map((k) => [k, facts.some((x) => x.field === k) || (k === "dated_next_step" && !!first("next_step_date")) ? "known" : "unknown"])) as Prefill["qualification"];
  return {
    stageReached: (STAGES_REACHED as readonly string[]).includes(stage ?? "") ? (stage as StageReached) : null,
    nextStep: short(first("next_step")),
    nextStepDate: isDate(first("next_step_date")) ? first("next_step_date") : null,
    ladderRung: null,
    objections: facts.filter((x) => x.field === "objection").map((x) => x.value.slice(0, 200)).slice(0, 5),
    qualification,
    qualified: false,
  };
}

function checkPrefill(raw: unknown, fallback: Prefill): Prefill {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const o = raw as Record<string, unknown>;
  const q = (o.qualification ?? {}) as Record<string, unknown>;
  return {
    stageReached: (STAGES_REACHED as readonly string[]).includes(o.stage_reached as string) ? (o.stage_reached as StageReached) : fallback.stageReached,
    nextStep: short(o.next_step) ?? fallback.nextStep,
    nextStepDate: isDate(o.next_step_date) ? (o.next_step_date as string) : fallback.nextStepDate,
    ladderRung: isRung(o.ladder_rung) ? (o.ladder_rung as string) : null,
    objections: Array.isArray(o.objections) ? o.objections.map((x) => short(x)).filter((x): x is string => !!x).slice(0, 5) : fallback.objections,
    qualification: Object.fromEntries(QUALIFICATION_KEYS.map((k) => [k, q[k] === "known" ? "known" : "unknown"])) as Prefill["qualification"],
    qualified: o.qualified === true,
  };
}

/** OUTCOME.paste: notes or a transcript → QX → agent 17 → the card's unedited fields. */
export async function prefillOutcome(
  db: Db,
  ctx: ActionContext,
  input: { meetingId: string; text: string } & PrefillDeps,
): Promise<ActionResult<{ prefilled: boolean; injectionSuspected: boolean }>> {
  const text = input.text ?? "";
  if (!text.trim()) return { ok: false, code: "invalid", message: OUTCOME_MESSAGES.empty };
  const m = await meetingInfo(db, ctx.ws, input.meetingId);
  if (!m) return { ok: false, code: "invalid", message: OUTCOME_MESSAGES.notFound };

  const read = await input.qx.extract({ kind: "meeting_notes", text, mediaType: "text/plain", url: null });
  let prefill: Prefill | null = null;
  let suspected = false;
  if (read.ok) {
    suspected = read.output.injection_suspected;
    const fallback = prefillFromFacts(read.output.facts);
    const factLines = read.output.facts.map((f) => `- ${f.field}: ${f.value}`).join("\n") || "(no facts)";
    const res = await input.model({ tier: "mid", system: PREFILL_SYSTEM, messages: [{ role: "user", content: `Facts:\n${factLines}` }], maxTokens: 512, schemaName: "outcome_prefill" });
    let parsed: unknown = null;
    if (res.outcome === "ok" && res.text) {
      try {
        parsed = JSON.parse(res.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""));
      } catch {
        parsed = null;
      }
    }
    prefill = checkPrefill(parsed, fallback);
  }

  return runAction(db, ctx, {
    name: "outcome.prefill",
    idempotencyId: `outcome.prefill:${input.meetingId}:${input.nowMs}`,
    input: { meetingId: input.meetingId, chars: text.length },
    subject: input.meetingId,
    run: async (tx) => {
      await tx.query(
        `insert into meeting_outcomes (workspace_id, meeting_id, notes) values ($1, $2, $3)
         on conflict (meeting_id) do update set notes = excluded.notes`,
        [ctx.ws, input.meetingId, text],
      );
      if (!prefill) return { prefilled: false, injectionSuspected: suspected };
      const cur = (await tx.query<{ confirmed: boolean; edited_fields: string[] }>("select confirmed, edited_fields from meeting_outcomes where meeting_id = $1", [input.meetingId])).rows[0];
      await tx.query("update meeting_outcomes set prefill = $2::jsonb, qualification = $3::jsonb where meeting_id = $1", [input.meetingId, JSON.stringify(prefill), JSON.stringify(prefill.qualification)]);
      if (cur.confirmed) return { prefilled: true, injectionSuspected: suspected };
      const edited = new Set(cur.edited_fields);
      const set = (f: EditableField, v: unknown) => (edited.has(f) ? null : tx.query(`update meeting_outcomes set ${COLUMN[f]} = $2 where meeting_id = $1`, [input.meetingId, v]));
      await set("stageReached", prefill.stageReached);
      await set("nextStep", prefill.nextStep);
      await set("nextStepDate", prefill.nextStepDate);
      await set("ladderRung", prefill.ladderRung);
      await set("qualified", prefill.qualified);
      await tx.query("update meeting_outcomes set objections = $2 where meeting_id = $1", [input.meetingId, prefill.objections]);
      return { prefilled: true, injectionSuspected: suspected };
    },
  }) as Promise<ActionResult<{ prefilled: boolean; injectionSuspected: boolean }>>;
}

function validField(field: EditableField, value: unknown): boolean {
  if (value === null) return field !== "qualified";
  switch (field) {
    case "stageReached":
      return (STAGES_REACHED as readonly string[]).includes(value as string);
    case "nextStep":
      return typeof value === "string" && value.length <= 300;
    case "nextStepDate":
      return isDate(value);
    case "ladderRung":
      return isRung(value);
    case "closeReason":
      return typeof value === "string" && value in CLOSE_REASONS;
    case "qualified":
      return typeof value === "boolean";
  }
}

/** A founder edit: saved, logged in edit_history, and protected from later prefills. */
export async function editOutcomeField(
  db: Db,
  ctx: ActionContext,
  input: { meetingId: string; field: EditableField; value: string | boolean | null; nowMs: number },
): Promise<ActionResult<{ field: EditableField }>> {
  const value = typeof input.value === "string" && input.value.trim() === "" ? null : typeof input.value === "string" ? input.value.trim() : input.value;
  return runAction(db, ctx, {
    name: "outcome.edit",
    idempotencyId: `outcome.edit:${input.meetingId}:${input.field}:${input.nowMs}`,
    input: { meetingId: input.meetingId, field: input.field },
    subject: input.meetingId,
    validate: () => ((EDITABLE_FIELDS as readonly string[]).includes(input.field) && validField(input.field, value) ? true : "That value isn't valid."),
    run: async (tx) => {
      await tx.query("insert into meeting_outcomes (workspace_id, meeting_id) values ($1, $2) on conflict (meeting_id) do nothing", [ctx.ws, input.meetingId]);
      const col = COLUMN[input.field];
      const before = (await tx.query<Record<string, unknown>>(`select ${col} as v from meeting_outcomes where meeting_id = $1`, [input.meetingId])).rows[0]?.v ?? null;
      const entry = { field: input.field, from: before, to: value, at: isoAt(input.nowMs) };
      await tx.query(
        `update meeting_outcomes set ${col} = $2,
           edited_fields = case when $3 = any(edited_fields) then edited_fields else array_append(edited_fields, $3) end,
           edit_history = edit_history || $4::jsonb
         where meeting_id = $1`,
        [input.meetingId, value, input.field, JSON.stringify([entry])],
      );
      return { field: input.field };
    },
  });
}

export interface ConfirmFields {
  stageReached: string | null;
  qualified: boolean;
  nextStep: string | null;
  nextStepDate: string | null;
  closeReason: string | null;
  ladderRung?: string | null;
  amountEst?: number | null;
  closeDate?: string | null;
}

/** A plain follow-up draft for the founder to review and send from their own mail. Never sent here. */
export function followupDraft(o: { personName: string | null; nextStep: string | null; nextStepDate: string | null; closeReason: string | null }): string {
  const hi = o.personName ? `Hi ${o.personName.split(/\s+/)[0]},` : "Hi,";
  if (o.closeReason && !o.nextStep) return `${hi}\n\nThanks for your time today. I understand now isn't the right time, and I appreciate you being direct. If anything changes, I'd be glad to talk again.\n\nBest,`;
  return `${hi}\n\nThanks for your time today. As agreed, the next step is: ${o.nextStep ?? "to be agreed"}${o.nextStepDate ? ` on ${o.nextStepDate}` : ""}. Let me know if anything changes before then.\n\nBest,`;
}

/** OUTCOME.confirm: one step. Records the outcome, moves the account, queues the follow-up draft. */
export async function confirmOutcome(
  db: Db,
  ctx: ActionContext,
  input: { meetingId: string; fields: ConfirmFields; nowMs: number; idempotencyId?: string },
): Promise<ActionResult<{ accountStatus: string | null; dealId: string | null }>> {
  const m = await meetingInfo(db, ctx.ws, input.meetingId);
  const f = input.fields;
  const nextStep = short(f.nextStep, 300);
  const closeReason = f.closeReason && f.closeReason in CLOSE_REASONS ? (f.closeReason as CloseReason) : null;
  const preSeed = m?.current_stage === "pre_seed";
  const result = await runAction(db, ctx, {
    name: "outcome.confirm",
    idempotencyId: input.idempotencyId ?? `outcome.confirm:${input.meetingId}:${input.nowMs}`,
    input: { meetingId: input.meetingId, qualified: f.qualified, closeReason, ladderRung: f.ladderRung ?? null },
    subject: input.meetingId,
    validate: () => {
      if (!m) return OUTCOME_MESSAGES.notFound;
      if (m.status === "cancelled") return OUTCOME_MESSAGES.gone;
      if (m.starts_ms > input.nowMs) return OUTCOME_MESSAGES.notYet;
      if (f.closeReason && !closeReason) return "Pick a close reason from the list.";
      if (f.stageReached && !(STAGES_REACHED as readonly string[]).includes(f.stageReached)) return "Pick the stage reached.";
      if (!closeReason && !(nextStep && isDate(f.nextStepDate))) return OUTCOME_MESSAGES.needNext;
      if (preSeed && !isRung(f.ladderRung)) return OUTCOME_MESSAGES.needRung;
      if (f.ladderRung && !isRung(f.ladderRung)) return OUTCOME_MESSAGES.needRung;
      if (f.closeDate && !isDate(f.closeDate)) return "Pick a close date.";
      if (f.amountEst !== undefined && f.amountEst !== null && !(Number.isFinite(f.amountEst) && f.amountEst >= 0)) return "The amount must be a number of 0 or more.";
      return true;
    },
    run: async (tx) => {
      const mi = m as MeetingInfo;
      const kit = await tx.query<{ v: number | null }>("select max(kit_version)::int as v from meeting_kits where meeting_id = $1", [mi.id]);
      const person = await tx.query<{ name: string | null }>("select p.name from meetings m left join people p on p.id = m.person_id where m.id = $1", [mi.id]);
      const draft = followupDraft({ personName: person.rows[0]?.name ?? null, nextStep, nextStepDate: f.nextStepDate, closeReason });
      await tx.query(
        `insert into meeting_outcomes (workspace_id, meeting_id) values ($1, $2) on conflict (meeting_id) do nothing`,
        [ctx.ws, mi.id],
      );
      await tx.query(
        `update meeting_outcomes set confirmed = true, confirmed_by = $2, confirmed_at = to_timestamp($3::double precision / 1000),
           stage_reached = $4, qualified = $5, next_step = $6, next_step_date = $7::date, close_reason = $8, ladder_rung = $9,
           amount_est = $10, close_date = $11::date, kit_version = $12, followup_draft = $13, followup_status = 'awaiting_review'
         where meeting_id = $1`,
        [mi.id, ctx.actorId ?? null, input.nowMs, f.stageReached ?? null, f.qualified, nextStep, isDate(f.nextStepDate) ? f.nextStepDate : null, closeReason, f.ladderRung ?? null, f.amountEst ?? null, f.closeDate ?? null, kit.rows[0]?.v ?? null, draft],
      );
      if (mi.status !== "outcome_confirmed") await tx.query("update meetings set status = 'outcome_confirmed' where id = $1", [mi.id]);
      if (!mi.account_id) return { accountStatus: null, dealId: null };
      const acc = (await tx.query<{ status: string }>("select status from accounts where id = $1", [mi.account_id])).rows[0];
      let dealId: string | null = null;
      let status = acc?.status ?? null;
      if (f.qualified) {
        const open = await tx.query<{ id: string }>("select id from deals where account_id = $1 and stage not in ('won','lost')", [mi.account_id]);
        dealId = open.rows[0]?.id ?? null;
        if (!dealId) {
          const d = await tx.query<{ id: string }>(
            `insert into deals (workspace_id, account_id, meeting_id, stage, amount_est, close_date, owner_user_id, last_activity_at)
             values ($1, $2, $3, 'qualified', $4, $5::date, $6, to_timestamp($7::double precision / 1000)) returning id`,
            [ctx.ws, mi.account_id, mi.id, f.amountEst ?? null, f.closeDate ?? null, ctx.actorId ?? null, input.nowMs],
          );
          dealId = d.rows[0].id;
        } else {
          await tx.query("update deals set last_activity_at = to_timestamp($2::double precision / 1000) where id = $1", [dealId, input.nowMs]);
        }
        if (status === "meeting") {
          await tx.query("update accounts set status = 'opportunity', status_reason = 'outcome confirmed: qualified' where id = $1", [mi.account_id]);
          status = "opportunity";
        }
      } else if (closeReason && status === "meeting") {
        await tx.query("update accounts set status = 'lost', status_reason = $2 where id = $1", [mi.account_id, `outcome confirmed: ${closeReason}`]);
        status = "lost";
      }
      return { accountStatus: status, dealId };
    },
  });
  if (result.ok && result.applied && m) {
    // Learning reads only confirmed outcomes (F-S6-06). Until BP-06's event log is on main the
    // provider is not built: the confirmed row itself is the record BP-19 reads (D522).
    const type: EventType = f.qualified ? "qualified" : closeReason ? "lost" : "meeting";
    const events: Array<{ type: EventType; data: Record<string, string | number | boolean | null> }> = [
      { type, data: { meeting_outcome: true, stage_reached: f.stageReached ?? null, close_reason: closeReason, kit_version: null } },
    ];
    if (f.ladderRung && f.ladderRung !== "none") events.push({ type: "commitment", data: { meeting_outcome: true, rung: f.ladderRung, rung_label: RUNG_LABELS[f.ladderRung as keyof typeof RUNG_LABELS] } });
    for (const e of events) {
      try {
        await provider("events-append").append(ctx.ws, { type: e.type, accountId: m.account_id, personId: null, actor: "user", data: e.data, occurredAt: isoAt(input.nowMs) });
      } catch (err) {
        if (!(err instanceof NotBuiltError)) throw err;
      }
    }
  }
  return result;
}

/** OUTCOME.noshow: only once the meeting time has passed. */
export async function markNoShow(db: Db, ctx: ActionContext, input: { meetingId: string; nowMs: number }): Promise<ActionResult<{ meetingId: string }>> {
  const m = await meetingInfo(db, ctx.ws, input.meetingId);
  return runAction(db, ctx, {
    name: "meeting.no_show",
    idempotencyId: `meeting.no_show:${input.meetingId}:${m?.starts_ms ?? 0}`,
    input,
    subject: input.meetingId,
    validate: () => {
      if (!m) return OUTCOME_MESSAGES.notFound;
      if (m.starts_ms > input.nowMs) return OUTCOME_MESSAGES.notYet;
      if (!["booked", "rescheduled", "held"].includes(m.status)) return "This meeting already has an outcome.";
      return true;
    },
    run: async (tx) => {
      await tx.query("update meetings set status = 'no_show' where id = $1", [input.meetingId]);
      return { meetingId: input.meetingId };
    },
  });
}

/** The card for one meeting (empty when nothing is saved yet). */
export async function getOutcome(db: Db, ws: string, meetingId: string): Promise<Outcome> {
  const r = await db.query<{
    confirmed: boolean;
    stage_reached: StageReached | null;
    qualified: boolean;
    qualification: Outcome["qualification"];
    next_step: string | null;
    next_step_date: string | null;
    ladder_rung: string | null;
    close_reason: CloseReason | null;
    objections: string[];
    edited_fields: string[];
    edit_history: Outcome["editHistory"];
    kit_version: number | null;
    followup_draft: string | null;
    followup_status: string | null;
    has_notes: boolean;
  }>(
    `select confirmed, stage_reached, qualified, qualification, next_step, next_step_date::text, ladder_rung, close_reason, objections,
            edited_fields, edit_history, kit_version, followup_draft, followup_status, notes is not null as has_notes
       from meeting_outcomes where workspace_id = $1 and meeting_id = $2`,
    [ws, meetingId],
  );
  const o = r.rows[0];
  if (!o)
    return {
      meetingId, confirmed: false, stageReached: null, qualified: false, qualification: {}, nextStep: null, nextStepDate: null, ladderRung: null,
      closeReason: null, objections: [], editedFields: [], editHistory: [], kitVersion: null, followupDraft: null, followupStatus: null, hasNotes: false,
    };
  return {
    meetingId,
    confirmed: o.confirmed,
    stageReached: o.stage_reached,
    qualified: o.qualified,
    qualification: o.qualification ?? {},
    nextStep: o.next_step,
    nextStepDate: o.next_step_date,
    ladderRung: o.ladder_rung,
    closeReason: o.close_reason,
    objections: o.objections ?? [],
    editedFields: o.edited_fields ?? [],
    editHistory: o.edit_history ?? [],
    kitVersion: o.kit_version,
    followupDraft: o.followup_draft,
    followupStatus: o.followup_status,
    hasNotes: o.has_notes,
  };
}
