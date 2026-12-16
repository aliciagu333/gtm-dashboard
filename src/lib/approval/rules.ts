/**
 * BP-09 bulk approve rules (GC-A4, GC-A5, F-S3-17, F-S2-20). Pure: eligibility and hold-backs for
 * one account, and start dates that keep every day's sends under the mailbox cap.
 */
import { utcDayKey, dayStartMs } from "./time";
import { FRESH_TRIGGER_MAX_DAYS, FRESH_REGULATION_DAYS } from "../research/tiers";

// The same windows the tiering uses (BP-05a), one source.
export const FRESH_TRIGGER_DAYS = { default: FRESH_TRIGGER_MAX_DAYS, regulated: FRESH_REGULATION_DAYS } as const;
export const BULK_MIN_MET = 7;

export const HOLD_LABELS = {
  new_segment: "First account in this segment",
  edited_by_others: "Edited by someone else",
  compliance_unknown: "Compliance not verified",
  new_claim_type: "A kind of fact not used before",
  c_level_first_touch: "First email to a C-level person",
  eu_uk_ca_recipient: "Recipient in the EU, UK or Canada",
  money_claim: "Mentions a price or money",
  inbound_influenced: "Shaped by something they sent",
  new_sending_domain: "First email from this sending domain",
  snoozed: "Snoozed",
  disconfirm_missing: "One more answer needed",
} as const;

/** BP-25: approval refusals that bulk shows as held back rather than excluded. */
export const HOLD_REFUSALS = new Set<string>(["snoozed", "disconfirm_missing"]);

export const INELIGIBLE_LABELS = {
  reply: "Replies are approved one at a time",
  below_7: "Meets fewer than 7 of 10",
  no_fresh_trigger: "No recent trigger",
  required_missing: "A required criterion isn't met",
  why_unsourced: "Why them or Why now has no source",
  stale_version: "Changed since the summary opened",
  email_invalid: "A recipient's email isn't verified",
  not_ready: "Some steps still need their checks",
  suppressed: "Recipient opted out",
} as const;

export interface BulkFacts {
  kind: "sequence" | "reply";
  met: number;
  requiredMet: boolean;
  /** Age of the Why now trigger's source in days; null = no trigger. */
  triggerAgeDays: number | null;
  regulated: boolean;
  whyThemSourced: boolean;
  whyNowSourced: boolean;
  complianceKnown: boolean;
  newSegment: boolean;
  editedByOthers: boolean;
  unusual: string[];
}

export interface Eligibility {
  eligible: boolean;
  ineligible: string[];
  held: string[];
}

export function bulkEligibility(f: BulkFacts): Eligibility {
  if (f.kind !== "sequence") return { eligible: false, ineligible: ["reply"], held: [] };
  const ineligible: string[] = [];
  if (!(f.met >= BULK_MIN_MET)) ineligible.push("below_7");
  const fresh = f.regulated ? FRESH_TRIGGER_DAYS.regulated : FRESH_TRIGGER_DAYS.default;
  if (f.triggerAgeDays === null || !(f.triggerAgeDays <= fresh)) ineligible.push("no_fresh_trigger");
  if (!f.requiredMet) ineligible.push("required_missing");
  if (!f.whyThemSourced || !f.whyNowSourced) ineligible.push("why_unsourced");
  const held: string[] = [];
  if (f.newSegment) held.push("new_segment");
  if (f.editedByOthers) held.push("edited_by_others");
  if (f.regulated && !f.complianceKnown) held.push("compliance_unknown");
  for (const u of f.unusual) if (u !== "new_segment" && !held.includes(u)) held.push(u);
  return { eligible: ineligible.length === 0 && held.length === 0, ineligible, held };
}

const DAY = 86_400_000;
export const addDays = (day: string, n: number): string => utcDayKey(dayStartMs(day) + n * DAY);

export interface StartPlan {
  starts: Record<string, string>;
  perDay: Record<string, number>;
  firstStart: string;
  lastStart: string;
}

/**
 * Each account starts on the earliest day from `startDay` on which every one of its emails
 * (start + offset) still fits under `cap`, counting sends already planned (`used`).
 */
export function planStarts(o: { accounts: Array<{ id: string; emailOffsets: number[] }>; cap: number; startDay: string; used?: Record<string, number> }): StartPlan {
  const perDay: Record<string, number> = { ...(o.used ?? {}) };
  const starts: Record<string, string> = {};
  const cap = Math.max(1, Math.floor(o.cap));
  for (const a of o.accounts) {
    const offsets = a.emailOffsets.length ? a.emailOffsets : [];
    let k = 0;
    // Bounded: with cap >= 1 a free day always exists within accounts × offsets days.
    for (; k < 3650; k++) {
      const start = addDays(o.startDay, k);
      if (offsets.every((off) => (perDay[addDays(start, off)] ?? 0) + offsets.filter((x) => x === off).length <= cap)) break;
    }
    const start = addDays(o.startDay, k);
    for (const off of offsets) {
      const d = addDays(start, off);
      perDay[d] = (perDay[d] ?? 0) + 1;
    }
    starts[a.id] = start;
  }
  const days = Object.values(starts).sort();
  return { starts, perDay, firstStart: days[0] ?? o.startDay, lastStart: days[days.length - 1] ?? o.startDay };
}
