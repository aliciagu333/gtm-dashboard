// BP-17 test helpers: a held or upcoming meeting on an account that reached `meeting` the BP-16 way
// (approved, step 1 sent, in sequence, then "Booked"), with sourced claims for kit citations, and
// scripted agent 11 (meeting_kit) and agent 17 (outcome_prefill) outputs. A builder may widen these
// helpers (D145), never an assertion.
import type { Db } from "./db";
import { T0 } from "./drafting";
import { approverCtx, seedSequence, seedFit, markFirstSent } from "./approval";
import { approveSequence } from "../../src/lib/approval/approve";
import { markBooked } from "../../src/lib/booking/actions";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const fmtLocal = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function localUtc(ms: number): string {
  const p = Object.fromEntries(fmtLocal.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export async function seedMeeting(db: Db, o: { stage?: "pre_seed" | "seed" | "series_a_plus"; startsAtMs?: number; domain?: string; bookedAtMs?: number } = {}) {
  const s = await seedSequence(db, { steps: 3, domain: o.domain });
  const fit = await seedFit(db, s);
  await db.query("update workspaces set current_stage = $2 where id = $1", [s.ws, o.stage ?? "seed"]);
  const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
  if (!r.ok) throw new Error(r.message);
  await markFirstSent(db, s);
  await db.query("update accounts set status = 'in_sequence' where id = $1", [s.accountId]);
  const startsAtMs = o.startsAtMs ?? T0 + 2 * DAY;
  const b = await markBooked(db, approverCtx(s.ws), { accountId: s.accountId, personId: s.personId, local: localUtc(startsAtMs), zone: "UTC", nowMs: o.bookedAtMs ?? T0 });
  if (!b.ok) throw new Error(b.message);
  const meetingId = (await db.query<{ id: string }>("select id from meetings where account_id = $1", [s.accountId])).rows[0].id;
  return { ...s, meetingId, startsAtMs, claimId: fit.claimId };
}

/** Agent 11 output: every fact carries claim_ids; `uncited` plants one fact with none. */
export function kitOutput(o: { claimId: string; stage?: string; sayThisWords?: number; uncited?: string; qualificationState?: string; emptySections?: string[] }) {
  const words = Array.from({ length: o.sayThisWords ?? 80 }, (_, i) => (i === 0 ? "Thanks" : "word")).join(" ");
  const cited = (text: string) => ({ text, claim_ids: [o.claimId] });
  const sections: Record<string, unknown[]> = {
    attendees: [cited("Dana Reyes, Head of Support")],
    why_they_took_it: [cited("Support team doubling this quarter")],
    pains: [cited("Onboarding new support hires takes weeks")],
    talk_track: [cited("Open on the hiring news, then ask about ramp time")],
    questions: [cited("How long does a new hire take to handle tickets alone?")],
    objections: [cited("We already have a wiki: point to the ramp-time proof")],
    ask: [cited("A 30-minute working session with the support lead")],
  };
  for (const e of o.emptySections ?? []) sections[e] = [];
  if (o.uncited) sections.pains.push({ text: o.uncited, claim_ids: [] });
  return {
    say_this: words,
    sections,
    qualification_5: ["problem_with_cost", "second_stakeholder", "dated_next_step", "budget_range", "timeline"].map((field, i) => ({
      field,
      state: i === 0 ? (o.qualificationState ?? "known") : "unknown",
      claim_ids: i === 0 ? [o.claimId] : [],
    })),
    evidence_chosen: [o.claimId],
    evidence_dropped: [],
  };
}

/** Agent 17 prefill output (read through the quarantine). */
export function prefillOutput(o: { stageReached?: string; nextStep?: string | null; nextStepDate?: string | null; rung?: string | null; qualified?: boolean } = {}) {
  return {
    stage_reached: o.stageReached ?? "discovery",
    qualification: { problem_with_cost: "known", second_stakeholder: "unknown", dated_next_step: o.nextStep ? "known" : "unknown", budget_range: "unknown", timeline: "unknown" },
    next_step: o.nextStep === undefined ? "Working session with the support lead" : o.nextStep,
    next_step_date: o.nextStepDate === undefined ? "2026-12-18" : o.nextStepDate,
    ladder_rung: o.rung ?? null,
    objections: ["Already use a wiki"],
    qualified: o.qualified ?? false,
  };
}
