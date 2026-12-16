/**
 * The reply cards on Today → Needs you (SCREENS_SPEC §3a, F-S5-13): every reply waiting for the
 * Owner, oldest first, with their full message (plain text), "We think they mean", a one-line
 * decision and the full draft. Opt-outs, not-interested and auto-replies are handled and never
 * become cards (D101). Reads only.
 */
import type { PgClient } from "../db/client";
import type { ReplyIntent } from "../contracts/enums";
import { REPLY_RULES } from "./drafter";
import { draftContentHash, hasTable, liveDraft, loadReplies, replyToMs as toMs } from "./store";
import { stripQuoted } from "./quote";

type Q = Pick<PgClient, "query">;

export interface ReplyCardData {
  replyId: string;
  person: string;
  company: string;
  receivedAt: string;
  /** Their message: the new text, shown with the plain-text renderer (SEC-10). */
  message: string;
  intent?: ReplyIntent | null;
  /** "We think they mean …" in plain words. */
  intentLabel: string;
  decision: string;
  /** The full draft, or "" when there is none. */
  draft: string;
  draftId?: string | null;
  /** Hash of exactly what is shown; approval is refused if it changed (GC-A2). */
  contentHash: string;
  /** The reviewer held the draft; the reason is shown. */
  held?: boolean;
  reviewNotes?: string[];
  /** Why there is no draft (rule or AI off). */
  noDraftReason?: string | null;
  needsYou?: boolean;
}

export const INTENT_WORDS: Readonly<Record<ReplyIntent, string>> = {
  meeting_request: "they want to meet",
  interested: "they're interested",
  question_objection: "they have a question",
  referral: "they pointed you to someone else",
  wrong_person: "you reached the wrong person",
  not_now: "not right now",
  not_interested: "they're not interested",
  unsubscribe: "they asked to stop",
  out_of_office: "they're away",
  unsure: "we're not sure",
};

export function intentLabel(intent: ReplyIntent | null): string {
  return intent ? INTENT_WORDS[intent] : "we haven't sorted this one";
}

export async function replyCards(db: Q): Promise<ReplyCardData[]> {
  const rows = await loadReplies(db, "r.status in ('needs_owner','waiting_owner')");
  const out: ReplyCardData[] = [];
  for (const r of rows) {
    const d = await liveDraft(db, r.id);
    const noDraftReason = d ? null : r.intent ? (REPLY_RULES[r.intent].draft ? "We couldn't write a suggestion for this one. Answer it yourself." : (REPLY_RULES[r.intent] as { reason: string }).reason) : "Read it and decide how to answer. Sort replies with AI is off, so no suggestion was written.";
    out.push({
      replyId: r.id,
      person: r.personName ?? r.from,
      company: r.company ?? "",
      receivedAt: replyIsoOf(r.receivedAtMs),
      message: stripQuoted(r.body).trim() || r.body.trim(),
      intent: r.intent,
      intentLabel: intentLabel(r.intent),
      decision: d?.decision ?? (r.intent ? "Decide how to answer" : "Read and decide"),
      draft: d?.body ?? "",
      draftId: d?.id ?? null,
      contentHash: await draftContentHash(d, r.id),
      held: d?.status === "held",
      reviewNotes: d?.reviewNotes ?? [],
      noDraftReason,
      needsYou: !d,
    });
  }
  return out;
}

/** ISO string of an instant without the Date constructor (CC-25). */
export function replyIsoOf(ms: number): string {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  const frac = String(((ms % 1000) + 1000) % 1000).padStart(3, "0");
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:${g("second")}.${frac}Z`;
}

export interface ThreadItem {
  from: string;
  at: string;
  body: string;
  ours: boolean;
}

/** "Show the thread": our earlier messages and their replies, oldest first. Writes nothing. */
export async function replyThread(db: Q, replyId: string): Promise<ThreadItem[]> {
  const rows = await loadReplies(db, "r.id = $1", [replyId]);
  const r = rows[0];
  if (!r) return [];
  const items: ThreadItem[] = [];
  if (r.accountId && (await hasTable(db, "message_bodies")) && (await hasTable(db, "sequence_steps"))) {
    const sent = await db.query<{ body: string; sent_at: unknown }>(
      `select distinct on (st.id) mb.body, st.sent_at from sequence_steps st
         join sequences s on s.id = st.sequence_id
         join message_bodies mb on mb.step_id = st.id
        where s.account_id = $1 and st.status in ('sent','marked_sent') and st.sent_at is not null
        order by st.id, mb.version desc`,
      [r.accountId],
    );
    for (const s of sent.rows) items.push({ from: "You", at: replyIsoOf(toMs(s.sent_at)), body: s.body, ours: true });
  }
  const theirs = r.accountId
    ? await loadReplies(db, "coalesce(r.account_id, p.account_id) = $1 and r.received_at <= (select received_at from replies where id = $2)", [r.accountId, replyId])
    : rows;
  for (const t of theirs) items.push({ from: t.personName ?? t.from, at: replyIsoOf(t.receivedAtMs), body: stripQuoted(t.body).trim() || t.body, ours: false });
  return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** UI-33: a time in the recipient's zone, never the device's. */
export function theirTimeLabel(iso: string, zone: string): string {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(Date.parse(iso));
  return `${f.replace(/\s?(AM|PM)$/, (_, x: string) => ` ${x.toLowerCase()}`)} their time`;
}

/** "40 min ago" style age of a reply, from a fixed now (no clock read in render). */
export function replyAgeLabel(receivedAt: string, nowMs: number): string {
  const min = Math.max(0, Math.round((nowMs - Date.parse(receivedAt)) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
