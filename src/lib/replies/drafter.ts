/**
 * Reply drafter, agent 10 (AGENTS §3 #10; F-S5-02, D80, D101): one rule per reply intent gives a
 * draft or a stated "no draft". The drafter reads the triage fields, the last message we sent and
 * the product cards, never the raw reply text (the reply is untrusted; only the quarantine reads
 * it). The reviewer, agent 8, checks every draft; a draft it fails is held with the reason, never
 * offered as ready. Nothing here sends: a draft waits for the Owner's single approval (GC-A3).
 */
import { callModel, type CallModelDeps } from "../ai/client";
import { hasUrlOrMarkup, parseModelJson } from "../compliance/qx-validate";
import type { ReplyIntent } from "../contracts/enums";
import type { TriageFields } from "./triage";

export type ReplyAction = "book" | "answer" | "ask_for_owner" | "close_note" | "none";

export type ReplyRule = { draft: true; action: ReplyAction; guide: string } | { draft: false; action: "none"; reason: string };

/** F-S5-02: a rule for every DATA_MODEL reply_intent. */
export const REPLY_RULES: Readonly<Record<ReplyIntent, ReplyRule>> = {
  meeting_request: { draft: true, action: "book", guide: "Agree to meet and offer the founder's booking link; propose no times the founder has not offered." },
  interested: { draft: true, action: "book", guide: "Thank them, answer briefly from the product facts, and offer a short call with the booking link." },
  question_objection: { draft: true, action: "answer", guide: "Answer the question from the product facts only; where a fact is missing, mark [add your answer]." },
  referral: { draft: true, action: "answer", guide: "Thank them and ask for a short introduction to the person they named." },
  wrong_person: { draft: true, action: "ask_for_owner", guide: "One short note asking who owns this area (D80). Never follow up again after it." },
  not_now: { draft: false, action: "none", reason: "They asked to hear back later, so no reply is needed now." },
  not_interested: { draft: false, action: "none", reason: "They said no. They are removed from your list and get no closing note (D101)." },
  unsubscribe: { draft: false, action: "none", reason: "They asked to stop. They are removed from your list at once and get no reply." },
  out_of_office: { draft: false, action: "none", reason: "An out-of-office reply needs no answer." },
  unsure: { draft: false, action: "none", reason: "We couldn't tell what they mean, so read it and decide yourself." },
};

export const DRAFTER_PROMPT_VERSION = "reply-drafter-v1";
export const REPLY_REVIEWER_PROMPT_VERSION = "reply-reviewer-v1";
const ACTIONS: readonly ReplyAction[] = ["book", "answer", "ask_for_owner", "close_note", "none"];
export const REPLY_REVIEW_MODES = ["unsupported_claim", "proof_above_permission", "wrong_stage_stance", "voice", "creepy_personalization", "legal_content"] as const;
export const BOOKING_PLACEHOLDER = "[add your booking link]";

export interface DraftInput {
  intent: ReplyIntent;
  fields: TriageFields;
  lastSent: { subject: string; body: string } | null;
  /** Product facts the draft may use (card id + text). */
  cards: Array<{ id: string; text: string }>;
  bookingUrl: string | null;
}

export type DraftResult =
  | {
      status: "drafted";
      body: string;
      decision: string;
      action: ReplyAction;
      claimIds: string[];
      review: "ok" | "held";
      reviewNotes: string[];
    }
  | { status: "no_draft"; reason: string };

const DRAFTER_SYSTEM = [
  "You draft a short reply for a founder to send after a prospect answered their email. The founder approves or edits it; you never send.",
  "Use only the product facts given. Never promise anything beyond them. Plain, warm, brief; no links except the booking link given.",
  "Answer with one JSON object with exactly these keys: decision (12 words or fewer), draft_body, claim_ids (ids of the facts used), proposed_action (book, answer, ask_for_owner, close_note or none).",
].join("\n");

const REVIEWER_SYSTEM = [
  "You review a reply draft before a founder sees it. Check each failure mode and answer one JSON object: {\"checks\": [{failure_mode, verdict, line, fix_hint}]}.",
  `Failure modes: ${REPLY_REVIEW_MODES.join(", ")}. verdict is pass or fail.`,
].join("\n");

function drafterMessage(input: DraftInput, rule: Extract<ReplyRule, { draft: true }>): string {
  // Triage fields only: the raw reply never reaches the drafter (AGENTS §3 #10).
  return JSON.stringify({
    intent: input.intent,
    rule: rule.guide,
    proposed_action: rule.action,
    triage: { return_date: input.fields.return_date, referred_name: input.fields.referred_name, question_summary: input.fields.question_summary },
    last_message_sent: input.lastSent,
    product_facts: input.cards,
    booking_link: input.bookingUrl,
  });
}

function validDraft(text: string | null): { decision: string; draft_body: string; claim_ids: string[]; proposed_action: ReplyAction } | null {
  const o = parseModelJson(text);
  if (!o) return null;
  if (typeof o.decision !== "string" || typeof o.draft_body !== "string" || !o.draft_body.trim()) return null;
  if (!Array.isArray(o.claim_ids) || !o.claim_ids.every((c) => typeof c === "string")) return null;
  if (typeof o.proposed_action !== "string" || !(ACTIONS as readonly string[]).includes(o.proposed_action)) return null;
  return { decision: o.decision.slice(0, 120), draft_body: o.draft_body.slice(0, 5_000), claim_ids: o.claim_ids as string[], proposed_action: o.proposed_action as ReplyAction };
}

/** A meeting draft carries the booking link, or marks where it goes (BP-16 sets it up). */
function withBooking(body: string, action: ReplyAction, bookingUrl: string | null): string {
  if (action !== "book") return body;
  if (bookingUrl) return body.includes(bookingUrl) ? body : `${body.trimEnd()}\n\nHere's my calendar: ${bookingUrl}`;
  return body.toLowerCase().includes("add your booking link") ? body : `${body.trimEnd()}\n\n${BOOKING_PLACEHOLDER}`;
}

async function review(body: string, input: DraftInput, ai: CallModelDeps): Promise<{ review: "ok" | "held"; notes: string[] }> {
  const r = await callModel(
    {
      tier: "large",
      system: REVIEWER_SYSTEM,
      messages: [{ role: "user", content: JSON.stringify({ draft: body, last_message_sent: input.lastSent, product_facts: input.cards }) }],
      maxTokens: 800,
      schemaName: "reply_review",
    },
    ai,
  );
  if (r.outcome !== "ok") return { review: "held", notes: ["The draft couldn't be checked. Read it carefully before approving."] };
  const o = parseModelJson(r.text);
  const checks = Array.isArray(o?.checks) ? (o.checks as Array<Record<string, unknown>>) : null;
  if (!checks || checks.length === 0) return { review: "held", notes: ["The draft couldn't be checked. Read it carefully before approving."] };
  const failed = checks.filter((c) => c.verdict !== "pass");
  if (failed.length === 0) return { review: "ok", notes: [] };
  return {
    review: "held",
    notes: failed.map((c) => {
      const hint = typeof c.fix_hint === "string" && !hasUrlOrMarkup(c.fix_hint) ? c.fix_hint.slice(0, 200) : "";
      return `${String(c.failure_mode ?? "check")}${hint ? `: ${hint}` : ""}`;
    }),
  };
}

export async function draftReply(input: DraftInput, deps: { ai: CallModelDeps }): Promise<DraftResult> {
  const rule = REPLY_RULES[input.intent];
  if (!rule.draft) return { status: "no_draft", reason: rule.reason };
  const r = await callModel(
    { tier: "mid", system: DRAFTER_SYSTEM, messages: [{ role: "user", content: drafterMessage(input, rule) }], maxTokens: 1_000, schemaName: "reply_draft" },
    deps.ai,
  );
  const d = r.outcome === "ok" ? validDraft(r.text) : null;
  if (!d) return { status: "no_draft", reason: "We couldn't write a suggestion this time. Read the reply and answer it yourself." };
  // The rule's action wins over the model's (wrong person is always one ask-for-owner note, D80).
  const action = rule.action;
  const body = withBooking(d.draft_body, action, input.bookingUrl);
  const rv = await review(body, input, deps.ai);
  return { status: "drafted", body, decision: d.decision, action, claimIds: d.claim_ids, review: rv.review, reviewNotes: rv.notes };
}
