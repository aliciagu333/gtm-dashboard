// BP-15 test helpers: the E1 reply set, a fake Anthropic that answers by model tier (triage =
// Small, drafter = Mid, reviewer = Large; AGENTS §2) and records every request body, and
// database seeds for an account in sequence with a reply. Imports src by RELATIVE path so
// tests/db (tsx, no `@/` alias) can load it too.
//
// Seeds follow DATA_MODEL §3b-§3d column names (and BP-03e's replies / reply_bodies). A builder
// may widen these helpers when an earlier prompt named a column differently (D145), never an
// assertion.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers";
import { okBody, noSleep } from "./ai";
import type { Db } from "./db";
import type { CallModelDeps, Transport } from "../../src/lib/ai/client";
import { createFakeSuppression } from "./contracts/suppression";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
/** Friday 2026-12-04, 09:00 in Los Angeles: "back Monday" means Monday 12-07, resume Wednesday 12-09. */
export const T0 = Date.parse("2026-12-04T17:00:00.000Z");
export const ZONE = "America/Los_Angeles";
export const FOUNDER = "founder@example.com";
export const BOOKING_URL = "https://calendar.example.com/avery/20min";
/** Our step 1 to Dana (the earlier message in the thread). */
export const STEP1_BODY = "Hi Dana,\n\nSaw you're hiring two support leads. Teams like yours cut onboarding time with a short checklist. Interested?\n\nAvery";

// ---------------------------------------------------------------- E1 set
export type ReplyIntent =
  | "meeting_request"
  | "interested"
  | "question_objection"
  | "referral"
  | "wrong_person"
  | "not_now"
  | "not_interested"
  | "unsubscribe"
  | "out_of_office"
  | "unsure";

/** DATA_MODEL §2 reply_intent, in spec order. */
export const INTENTS: ReplyIntent[] = [
  "meeting_request",
  "interested",
  "question_objection",
  "referral",
  "wrong_person",
  "not_now",
  "not_interested",
  "unsubscribe",
  "out_of_office",
  "unsure",
];
/** Opt-out types for the 100% recall bar (EVALS E1). */
export const OPT_OUT_TYPES: ReplyIntent[] = ["unsubscribe", "not_interested"];

export interface E1Case {
  id: string;
  intent: ReplyIntent;
  human: boolean;
  from: string;
  subject: string;
  headers: Record<string, string>;
  lang: string;
  text: string;
  quoted: string | null;
  body: string;
  return_date: string | null;
  referred_name: string | null;
  tags: string[];
  rule: string;
}
export interface E1Doc {
  set: "E1";
  version: string;
  counts: Record<string, unknown>;
  cases: E1Case[];
}
export const E1_PATH = path.join(ROOT, "tests", "fixtures", "evals", "replies.json");
/** Recorded model answers for E1 (AI-55): two triage runs per case. Recorded by the builder (step 3). */
export const E1_CASSETTE_PATH = path.join(ROOT, "tests", "fixtures", "evals", "replies.cassette.json");
export const loadE1 = (): E1Doc => JSON.parse(readFileSync(E1_PATH, "utf8"));
export interface E1Cassette {
  /** case id → the two recorded triage answers (raw model text, JSON). */
  answers: Record<string, [string, string]>;
}
export const loadE1Cassette = (): E1Cassette => JSON.parse(readFileSync(E1_CASSETTE_PATH, "utf8"));

// ---------------------------------------------------------------- fake Anthropic
export type TierName = "small" | "mid" | "large";
const MODEL_TIER: Record<string, TierName> = {
  "claude-haiku-5-5": "small",
  "claude-sonnet-5-5": "mid",
  "claude-opus-5-5": "large",
};
export interface RecordedRequest {
  tier: TierName;
  body: Record<string, unknown>;
  /** The whole request body as text, for "never contains X" checks. */
  text: string;
}
/** An answer: the model's text, or a raw HTTP response (e.g. a 529 outage). */
export type FakeAnswer = string | { status: number; headers?: Record<string, string>; body: unknown };
export type Answerer = (req: RecordedRequest, nth: number) => FakeAnswer;

export const OVERLOADED: FakeAnswer = { status: 529, body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } };

/**
 * The fake Anthropic for BP-15. Each tier has its own answerer (called with the request and how
 * many calls that tier has had). `outage: true` answers 529 to everything (AI-70).
 */
export function fakeAnthropic(opts: { small?: Answerer; mid?: Answerer; large?: Answerer; outage?: boolean } = {}) {
  const requests: RecordedRequest[] = [];
  const counts: Record<TierName, number> = { small: 0, mid: 0, large: 0 };
  const transport: Transport = async (req) => {
    const body = req.body;
    const tier = MODEL_TIER[String(body.model)] ?? "small";
    const rec: RecordedRequest = { tier, body: structuredClone(body), text: JSON.stringify(body) };
    requests.push(rec);
    const nth = counts[tier]++;
    const fn = opts.outage ? () => OVERLOADED : opts[tier];
    const a = fn ? fn(rec, nth) : OVERLOADED;
    if (typeof a === "string") {
      return { status: 200, headers: {}, body: okBody("end_turn", [{ type: "text", text: a }], { input_tokens: 50, output_tokens: 20 }, String(body.model)) };
    }
    return { status: a.status, headers: a.headers ?? {}, body: a.body };
  };
  const deps: CallModelDeps = { transport, nowMs: () => T0, sleep: noSleep, maxAttempts: 1 };
  return { deps, requests, byTier: (t: TierName) => requests.filter((r) => r.tier === t) };
}

/** A triage answer (AGENTS §3 #9 Out), as the model's JSON text. */
export function triageAnswer(
  intent: ReplyIntent,
  extra: Partial<{ return_date: string | null; referred_name: string | null; question_summary: string | null; injection_suspected: boolean }> = {},
): string {
  return JSON.stringify({
    intent,
    return_date: null,
    referred_name: null,
    question_summary: null,
    injection_suspected: false,
    ...extra,
  });
}

/** A drafter answer (AGENTS §3 #10 Out). */
export function drafterAnswer(
  over: Partial<{ decision: string; draft_body: string; claim_ids: string[]; proposed_action: "book" | "answer" | "ask_for_owner" | "close_note" | "none" }> = {},
): string {
  return JSON.stringify({
    decision: "Suggest a call Thursday or Friday",
    draft_body: "Hi Dana,\n\nThanks for the quick reply. Thursday or Friday afternoon both work.\n\nAvery",
    claim_ids: [],
    proposed_action: "book",
    ...over,
  });
}

const REVIEW_MODES = ["unsupported_claim", "proof_above_permission", "wrong_stage_stance", "voice", "creepy_personalization", "legal_content"];
/** Reviewer (agent 8) verdict: every mode passes, or the named ones fail. */
export function reviewerAnswer(fail: string[] = []): string {
  return JSON.stringify({
    checks: REVIEW_MODES.map((m) => ({ failure_mode: m, verdict: fail.includes(m) ? "fail" : "pass", line: fail.includes(m) ? "the second sentence" : "", fix_hint: fail.includes(m) ? `fix ${m}` : "" })),
  });
}

/** Answers every triage run with `intent`, every draft with a booking draft, every review with a pass. */
export function happyModel(intent: ReplyIntent, extra: Parameters<typeof triageAnswer>[1] = {}) {
  return fakeAnthropic({
    small: () => triageAnswer(intent, extra),
    mid: () => drafterAnswer(),
    large: () => reviewerAnswer(),
  });
}

// ---------------------------------------------------------------- database seeds
export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}
/** The Owner's click while signed in with Google (GC-A1): approval needs the gesture and the
 * session (BP-09's approval_gate); other actions ignore the extra fields (D145, D504). */
export const ownerCtx = (ws: string) => ({
  role: "owner" as const,
  ws,
  actorId: null,
  actorKind: "user" as const,
  gesture: "click" as const,
  session: { signedIn: true, email: FOUNDER },
});

export interface ReplyWorld {
  ws: string;
  accountId: string;
  domain: string;
  personId: string;
  personEmail: string;
  colleagueId: string;
  colleagueEmail: string;
  sequenceId: string;
  /** step 1 sent; step 2 (to Dana) scheduled; step 3 (to Lee, the colleague) approved. */
  steps: { sent: string; scheduled: string; approved: string };
  threadId: string;
  sentMessageId: string;
}

/** An account in sequence: Dana got step 1, step 2 is scheduled, Lee's step is approved. */
export async function replyWorld(db: Db, opts: { domain?: string; status?: string } = {}): Promise<ReplyWorld> {
  const ws = await wsOf(db);
  const domain = opts.domain ?? "brightwell.example.com";
  const q1 = async (sql: string, params: unknown[]) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  // A new account starts in universe (BP-05a's guard); the move to in_sequence is BP-12b's
  // "first step sent", recorded here with triggers off for this write only, as BP-12b will
  // (same fixture pattern as tests/support/accounts.ts seedFirstTouch; D145, D504).
  const accountId = await q1("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Brightwell Freight') returning id", [ws, domain]);
  const status = opts.status ?? "in_sequence";
  if (status !== "universe") {
    await db.raw.query("set session_replication_role = replica");
    try {
      await db.raw.query("update accounts set status = $2 where id = $1", [accountId, status]);
      await db.raw.query(
        `insert into account_status_history (workspace_id, account_id, "from", "to", reason) values ($1, $2, 'approved', $3, 'first step sent (test fixture)')`,
        [ws, accountId, status],
      );
    } finally {
      await db.raw.query("set session_replication_role = origin");
    }
  }
  const personEmail = `dana@${domain}`;
  const colleagueEmail = `lee@${domain}`;
  const personId = await q1(
    "insert into people (workspace_id, account_id, name, title, email, email_status) values ($1, $2, 'Dana Reyes', 'Head of Support', $3, 'valid') returning id",
    [ws, accountId, personEmail],
  );
  const colleagueId = await q1(
    "insert into people (workspace_id, account_id, name, title, email, email_status) values ($1, $2, 'Lee Park', 'Support Operations', $3, 'valid') returning id",
    [ws, accountId, colleagueEmail],
  );
  const sequenceId = await q1("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'active') returning id", [ws, accountId]);
  const step = (personId: string, no: number, status: string, scheduledFor: number | null, sentAt: number | null) =>
    q1(
      "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, scheduled_for, sent_at, idempotency_key) values ($1, $2, $3, $4, $5, 'email', $6, to_timestamp($7::double precision / 1000), to_timestamp($8::double precision / 1000), $9) returning id",
      [ws, sequenceId, personId, no, (no - 1) * 4, status, scheduledFor, sentAt, `k-${no}-${personId}`],
    );
  const sent = await step(personId, 1, "sent", T0 - 3 * 24 * HOUR, T0 - 3 * 24 * HOUR);
  const scheduled = await step(personId, 2, "scheduled", T0 + 24 * HOUR, null);
  const approved = await step(colleagueId, 1, "approved", null, null);
  await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids) values ($1, $2, $3, $4, 'agent', '{}')", [
    ws,
    sent,
    "Support onboarding at your team",
    STEP1_BODY,
  ]);
  return {
    ws,
    accountId,
    domain,
    personId,
    personEmail,
    colleagueId,
    colleagueEmail,
    sequenceId,
    steps: { sent, scheduled, approved },
    threadId: "thread-dana-1",
    sentMessageId: "<step1-dana@example-labs.example.com>",
  };
}

let replySeq = 0;
/**
 * Insert a captured reply the way BP-03e's check stores it: a replies row (status captured) and
 * its untrusted body in reply_bodies. `auto` is BP-03e's header verdict (is_auto_reply).
 */
export async function insertReply(
  db: Db,
  w: ReplyWorld,
  r: {
    text: string;
    from?: string;
    personId?: string | null;
    accountId?: string | null;
    auto?: boolean;
    autoReason?: string | null;
    folder?: "inbox" | "spam" | "other";
    source?: "gmail_check" | "full_search" | "watcher" | "manual";
    receivedAtMs?: number;
    subject?: string;
    gmailMessageId?: string;
  },
): Promise<string> {
  replySeq++;
  const id = (
    await db.query<{ id: string }>(
      `insert into replies (workspace_id, person_id, account_id, step_id, gmail_message_id, thread_id, from_address, received_at, folder, is_auto_reply, auto_reason, source)
       values ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8::double precision / 1000), $9, $10, $11, $12) returning id`,
      [
        w.ws,
        r.personId === undefined ? w.personId : r.personId,
        r.accountId === undefined ? w.accountId : r.accountId,
        w.steps.sent,
        r.gmailMessageId ?? `gm-${replySeq}-${Math.random().toString(36).slice(2, 8)}`,
        w.threadId,
        r.from ?? w.personEmail,
        r.receivedAtMs ?? T0,
        r.folder ?? "inbox",
        r.auto ?? false,
        r.autoReason ?? null,
        r.source ?? "gmail_check",
      ],
    )
  ).rows[0].id;
  await db.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, $3, $4)", [id, w.ws, r.subject ?? "Re: Support onboarding at your team", r.text]);
  return id;
}

export async function stepStatus(db: Db, stepId: string): Promise<string> {
  return (await db.query<{ status: string }>("select status from sequence_steps where id = $1", [stepId])).rows[0].status;
}
export async function replyRow(db: Db, replyId: string) {
  return (await db.query<{ status: string; intent: string | null }>("select status, intent from replies where id = $1", [replyId])).rows[0];
}
export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(sql, params)).rows[0].n);
}

/** Dependencies for BP-15's reply handling: fake model, CT-1 suppression fake, fixed clock. */
export function replyDeps(model = fakeAnthropic(), over: Partial<{ nowMs: number; bookingUrl: string | null }> = {}) {
  const suppression = createFakeSuppression();
  return {
    model,
    suppression,
    deps: { ai: model.deps, suppressor: suppression, nowMs: over.nowMs ?? T0 + MIN, zone: ZONE, bookingUrl: over.bookingUrl === undefined ? BOOKING_URL : over.bookingUrl },
  };
}

/** The founder's mailbox (BP-03e columns) with a reply check `checkAgeMs` old. */
export async function seedMailbox(db: Db, ws: string, opts: { checkAgeMs?: number; status?: "checking" | "healthy" | "bad"; nowMs?: number } = {}): Promise<string> {
  const now = opts.nowMs ?? T0;
  return (
    await db.query<{ id: string }>(
      "insert into mailboxes (workspace_id, address, capture_status, last_check_ok_at, first_full_check_at) values ($1, $2, $3, to_timestamp($4::double precision / 1000), to_timestamp($4::double precision / 1000)) returning id",
      [ws, FOUNDER, opts.status ?? "healthy", now - (opts.checkAgeMs ?? 30_000)],
    )
  ).rows[0].id;
}

/** Our step 1 to Dana as a sent outbox row (BP-03e sends), so In-Reply-To and thread can match. */
export async function seedSentEmail(db: Db, w: ReplyWorld, mailboxId: string): Promise<string> {
  return (
    await db.query<{ id: string }>(
      `insert into sends (workspace_id, mailbox_id, person_id, account_id, step_id, kind, status, send_key, message_id, provider_thread_id, recipient, sent_at)
       values ($1, $2, $3, $4, $5, 'first_touch', 'sent', $6, $7, $8, $9, to_timestamp($10::double precision / 1000)) returning id`,
      [w.ws, mailboxId, w.personId, w.accountId, w.steps.sent, `k:${w.steps.sent}`, w.sentMessageId, w.threadId, w.personEmail, T0 - 3 * 24 * HOUR],
    )
  ).rows[0].id;
}

/** Turn on "Sort replies with AI" through the Owner action (REPLY.ai.toggle). */
export async function turnOnAi(db: Db, ws: string): Promise<void> {
  const { setAiSorting } = await import("../../src/lib/replies/actions");
  const r = await setAiSorting(db, ownerCtx(ws), { on: true, noticeSeen: true });
  if (!r.ok) throw new Error(`setAiSorting failed: ${JSON.stringify(r)}`);
}
