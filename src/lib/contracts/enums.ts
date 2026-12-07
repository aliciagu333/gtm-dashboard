// Contracts wave CT-W (D203): the DATA_MODEL §2 enum lists every remaining prompt shares, as
// data. One copy here, so BP-06…BP-33 never redefine them; tests/unit/contracts/enums.test.ts
// checks each list against docs/spec/DATA_MODEL.md §2 word for word.

export const ACCOUNT_STATUS = [
  "universe", "watch", "queued", "awaiting_owner", "approved", "in_sequence", "replied",
  "meeting", "opportunity", "won", "lost", "suppressed", "parked",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUS)[number];

export const STEP_STATUS = [
  "draft", "ready", "approved", "scheduled", "preflight", "sending", "sent", "failed_not_sent",
  "send_unknown", "cancelled", "blocked", "to_paste", "pasted", "marked_sent",
] as const;
export type StepStatus = (typeof STEP_STATUS)[number];

export const REPLY_INTENT = [
  "meeting_request", "interested", "question_objection", "referral", "wrong_person", "not_now",
  "not_interested", "unsubscribe", "out_of_office", "unsure",
] as const;
export type ReplyIntent = (typeof REPLY_INTENT)[number];

export const MEETING_STATUS = ["booked", "rescheduled", "cancelled", "held", "no_show", "outcome_confirmed"] as const;
export type MeetingStatus = (typeof MEETING_STATUS)[number];

export const DEAL_STAGE = ["discovery", "qualified", "evaluation", "proposal", "won", "lost"] as const;
export type DealStage = (typeof DEAL_STAGE)[number];

export const LADDER_RUNG = ["none", "user_call", "intro", "artifact", "design_partner", "paid_pilot"] as const;
export type LadderRung = (typeof LADDER_RUNG)[number];

export const PROOF_PERMISSION = ["named", "logo", "anonymized", "none"] as const;
export type ProofPermission = (typeof PROOF_PERMISSION)[number];

export const REGION = ["us", "eu", "uk", "ca", "other", "unknown"] as const;
export type Region = (typeof REGION)[number];

export const CHANNEL = ["email", "linkedin_connect_note", "linkedin_message"] as const;
export type Channel = (typeof CHANNEL)[number];

/** Steps an opt-out, a reply or a stop cancels (BP-11, BP-13, GC-C1, GC-D3): never sent ones. */
export const CANCELLABLE_STEP_STATUS: readonly StepStatus[] = [
  "draft", "ready", "approved", "scheduled", "preflight", "blocked", "to_paste", "pasted",
];

/** DATA_MODEL §2 table name for each list above. */
export const ENUM_SOURCES: Record<string, readonly string[]> = {
  account_status: ACCOUNT_STATUS,
  step_status: STEP_STATUS,
  reply_intent: REPLY_INTENT,
  meeting_status: MEETING_STATUS,
  deal_stage: DEAL_STAGE,
  ladder_rung: LADDER_RUNG,
  proof_permission: PROOF_PERMISSION,
  region: REGION,
  channel: CHANNEL,
};
