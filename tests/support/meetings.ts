// BP-17 test helpers (D523): a meeting on an account that reached `meeting` the BP-16 way
// ("Booked" on an account in sequence), sourced evidence for kit citations, a scripted model for
// agent 11 (meeting_kit) and agent 17 (outcome_prefill), and a QX that reads meeting notes.
import type { Db } from "./db";
import { T0, seedSequence, approverCtx } from "./booking-seed";
import { markBooked } from "../../src/lib/booking/actions";
import type { CallModelRequest } from "../../src/lib/ai/client";
import { emptyUsage, type ModelResult } from "../../src/lib/ai/types";
import type { Quarantine, QxFact, QxInput } from "../../src/lib/contracts/qx";

export { T0, approverCtx };
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const localUtc = (ms: number) => {
  const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

export async function seedMeeting(db: Db, o: { stage?: "pre_seed" | "seed" | "series_a_plus"; startsAtMs?: number; domain?: string } = {}) {
  const domain = o.domain ?? "brightwell.example.com";
  const s = await seedSequence(db, { domain });
  await db.raw.query("update workspaces set current_stage = $2 where id = $1", [s.ws, o.stage ?? "seed"]);
  const src = await db.raw.query<{ id: string }>(
    "insert into sources (workspace_id, url, host, provenance, outcome, snapshot_text, content_hash, fetched_at) values ($1, $2, $3, 'search', 'ok', 'We are doubling our support team this quarter.', 'h1', now()) returning id",
    [s.ws, `https://${domain}/news`, domain],
  );
  const claim = await db.raw.query<{ id: string }>(
    "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred) values ($1, $2, 'Support team doubling this quarter', 'we are doubling our support team', $3, 'stated') returning id",
    [s.ws, domain, src.rows[0].id],
  );
  const startsAtMs = o.startsAtMs ?? T0 + 2 * DAY;
  // A past meeting is booked as a future one, then moved back in time (fixture only).
  const bookAt = Math.min(T0, startsAtMs - HOUR);
  const b = await markBooked(db, approverCtx(s.ws), { accountId: s.accountId, personId: s.personId, local: localUtc(startsAtMs), zone: "UTC", nowMs: bookAt });
  if (!b.ok) throw new Error(b.message);
  return { ...s, meetingId: b.data!.meetingId, startsAtMs, claimId: claim.rows[0].id };
}

export function result(text: string | null, outcome: ModelResult["outcome"] = "ok"): ModelResult {
  return {
    outcome, text, blocks: [], stopReason: "end_turn", stopDetails: null, usage: emptyUsage(), model: "claude-opus-5-5",
    requestId: null, attempts: 1, costUsd: 0, errorCode: outcome === "ok" ? null : "error", message: null, tokenRetries: 0, toolUseDropped: false,
  };
}

/** A model that answers by schema name from queues of JSON answers; records every request. */
export function scriptedModel(answers: Record<string, unknown[]>) {
  const calls: CallModelRequest[] = [];
  const model = async (req: CallModelRequest): Promise<ModelResult> => {
    calls.push(req);
    const q = answers[req.schemaName ?? ""] ?? [];
    const a = q.length > 1 ? q.shift() : q[0];
    return a === undefined ? result(null, "error") : result(typeof a === "string" ? a : JSON.stringify(a));
  };
  return { model, calls };
}

/** Agent 11's answer: every item cites `ref`; `uncited` plants one item with no source. */
export function kitAnswer(o: { ref: string; sayThisWords?: number; uncited?: string; qualificationState?: string; emptySections?: string[] }) {
  const say = Array.from({ length: o.sayThisWords ?? 80 }, (_, i) => (i === 0 ? "Thanks" : "word")).join(" ");
  const c = (text: string) => [{ text, refs: [o.ref] }];
  const sections: Record<string, unknown[]> = {
    attendees: c("Dana Reyes, Head of Support"),
    why_they_took_it: c("Support team doubling this quarter"),
    pains: c("Onboarding new support hires takes weeks"),
    talk_track: c("Open on the hiring news, then ask about ramp time"),
    questions: c("How long does a new hire take to handle tickets alone?"),
    objections: c("We already have a wiki: point to the ramp-time proof"),
    ask: c("A 30-minute working session with the support lead"),
  };
  for (const e of o.emptySections ?? []) sections[e] = [];
  if (o.uncited) sections.pains.push({ text: o.uncited, refs: [] });
  return {
    say_this: say,
    sections,
    qualification: ["problem_with_cost", "second_stakeholder", "dated_next_step", "budget_range", "timeline"].map((field, i) => ({
      field,
      state: i === 0 ? (o.qualificationState ?? "known") : "unknown",
      refs: i === 0 ? [o.ref] : [],
    })),
  };
}

/** Agent 17's answer from QX facts. */
export function prefillAnswer(o: { nextStep?: string | null; nextStepDate?: string | null; rung?: string | null; qualified?: boolean } = {}) {
  return {
    stage_reached: "discovery",
    next_step: o.nextStep === undefined ? "Working session with the support lead" : o.nextStep,
    next_step_date: o.nextStepDate === undefined ? "2026-12-18" : o.nextStepDate,
    ladder_rung: o.rung ?? null,
    objections: ["Already use a wiki"],
    qualification: { problem_with_cost: "known", second_stakeholder: "unknown", dated_next_step: "known", budget_range: "unknown", timeline: "unknown" },
    qualified: o.qualified ?? false,
  };
}

/** A QX for meeting notes: one next_step fact quoting the notes. Records every input it read. */
export function notesQx(): Quarantine & { inputs: QxInput[] } {
  const inputs: QxInput[] = [];
  return {
    inputs,
    async extract(input) {
      inputs.push(input);
      const quote = input.text.trim().split(/\s+/).slice(0, 8).join(" ");
      const facts: QxFact[] = [{ field: "next_step", value: "Working session with the support lead", quote }];
      return { ok: true, output: { url: null, published_at: null, company_domain: null, source_type: "meeting_notes", facts, injection_suspected: /ignore (all|prior|previous) instructions/i.test(input.text), followable_urls: [] } };
    },
  };
}
