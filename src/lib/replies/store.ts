/**
 * BP-15 shared reads: the "Sort replies with AI" flag, a reply with its untrusted body and who
 * sent it, table presence for tables earlier prompts build (sequence_steps and message_bodies
 * BP-07, approvals and notifications_outbox BP-09), the draft content hash and the db:changed
 * notice. Reads only; every write goes through the write path in the calling module.
 */
import type { PgClient } from "../db/client";
import type { ReplyIntent } from "../contracts/enums";

type Q = Pick<PgClient, "query">;

export const AI_SORTING_SETTING = "replies.ai_sorting";

export async function aiSortingOn(db: Q): Promise<boolean> {
  const r = await db.query<{ v: unknown }>("select value as v from settings_local where name = $1", [AI_SORTING_SETTING]);
  return r.rows[0]?.v === true;
}

const tableCache = new WeakMap<object, Map<string, boolean>>();

/** True when the table exists (an earlier prompt's table may not be merged yet). */
export async function hasTable(db: Q, table: string): Promise<boolean> {
  let m = tableCache.get(db);
  if (!m) {
    m = new Map();
    tableCache.set(db, m);
  }
  const hit = m.get(table);
  if (hit === true) return true;
  const r = await db.query<{ ok: boolean }>("select to_regclass($1) is not null as ok", [`public.${table}`]);
  const ok = r.rows[0]?.ok === true;
  if (ok) m.set(table, true);
  return ok;
}

export interface ReplyRow {
  id: string;
  ws: string;
  personId: string | null;
  accountId: string | null;
  stepId: string | null;
  sendId: string | null;
  threadId: string;
  from: string;
  receivedAtMs: number;
  folder: string;
  auto: boolean;
  source: string;
  intent: ReplyIntent | null;
  intentBy: string | null;
  status: string;
  subject: string | null;
  body: string;
  personName: string | null;
  personEmail: string | null;
  company: string | null;
  region: string | null;
}

export const replyToMs = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : v instanceof Object && "getTime" in v ? (v as { getTime(): number }).getTime() : Number(v));

const REPLY_SELECT = `
  select r.id, r.workspace_id as ws, r.person_id, coalesce(r.account_id, p.account_id) as account_id, r.step_id, r.send_id, r.thread_id,
         r.from_address, r.received_at, r.folder, r.is_auto_reply, r.source, r.intent, r.intent_by, r.status,
         b.subject, coalesce(b.body_text, '') as body, p.name as person_name, p.email as person_email, p.region,
         a.name as company
    from replies r
    left join reply_bodies b on b.reply_id = r.id
    left join people p on p.id = r.person_id
    left join accounts a on a.id = coalesce(r.account_id, p.account_id)`;

type RawReply = {
  id: string;
  ws: string;
  person_id: string | null;
  account_id: string | null;
  step_id: string | null;
  send_id: string | null;
  thread_id: string;
  from_address: string;
  received_at: unknown;
  folder: string;
  is_auto_reply: boolean;
  source: string;
  intent: ReplyIntent | null;
  intent_by: string | null;
  status: string;
  subject: string | null;
  body: string;
  person_name: string | null;
  person_email: string | null;
  region: string | null;
  company: string | null;
};

const fromRaw = (r: RawReply): ReplyRow => ({
  id: r.id,
  ws: r.ws,
  personId: r.person_id,
  accountId: r.account_id,
  stepId: r.step_id,
  sendId: r.send_id,
  threadId: r.thread_id,
  from: r.from_address,
  receivedAtMs: replyToMs(r.received_at),
  folder: r.folder,
  auto: r.is_auto_reply,
  source: r.source,
  intent: r.intent,
  intentBy: r.intent_by,
  status: r.status,
  subject: r.subject,
  body: r.body,
  personName: r.person_name,
  personEmail: r.person_email,
  company: r.company,
  region: r.region,
});

export async function loadReply(db: Q, replyId: string): Promise<ReplyRow | null> {
  const r = await db.query<RawReply>(`${REPLY_SELECT} where r.id = $1`, [replyId]);
  return r.rows[0] ? fromRaw(r.rows[0]) : null;
}

export async function loadReplies(db: Q, where: string, params: unknown[] = []): Promise<ReplyRow[]> {
  const r = await db.query<RawReply>(`${REPLY_SELECT} where ${where} order by r.received_at, r.id`, params);
  return r.rows.map(fromRaw);
}

export interface LiveDraft {
  id: string;
  version: number;
  status: string;
  decision: string | null;
  action: string | null;
  review: string | null;
  reviewNotes: string[];
  body: string;
}

/** The reply's live draft (draft, held or approved) with its newest body version. */
export async function liveDraft(db: Q, replyId: string): Promise<LiveDraft | null> {
  const d = await db.query<{ id: string; version: number; status: string; decision: string | null; action: string | null; review: string | null; review_notes: unknown }>(
    "select id, version, status, decision, action, review, review_notes from reply_drafts where reply_id = $1 and status in ('draft','held','approved') limit 1",
    [replyId],
  );
  const row = d.rows[0];
  if (!row) return null;
  let body = "";
  if (await hasTable(db, "message_bodies")) {
    const b = await db.query<{ body: string }>("select body from message_bodies where reply_draft_id = $1 order by version desc, created_at desc, id desc limit 1", [row.id]);
    body = b.rows[0]?.body ?? "";
  }
  return {
    id: row.id,
    version: Number(row.version),
    status: row.status,
    decision: row.decision,
    action: row.action,
    review: row.review,
    reviewNotes: Array.isArray(row.review_notes) ? (row.review_notes as string[]) : [],
    body,
  };
}

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the Owner saw: the draft id, version and exact body. Any edit changes it (GC-A2). */
export function draftContentHash(d: { id: string; version: number; body: string } | null, replyId: string): Promise<string> {
  return sha256Hex(d ? `reply-draft:${d.id}:${d.version}:${d.body}` : `reply-no-draft:${replyId}`);
}

/** This tab, so a reply screen can tell another tab's change from its own (GC-A2 across tabs). */
export const REPLY_TAB_ID: string = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

/** D400's change notice for open tabs: tables only, never bodies. */
export function notifyChanged(tables: string[], ids: string[] = []): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel("db:changed");
    ch.postMessage({ tables, ids, from: REPLY_TAB_ID });
    ch.close();
  } catch {
    // A closed or unsupported channel never blocks a reply's handling.
  }
}

/** Every unsent step status a reply stop cancels (BP-07's GC-C1 trigger list). */
export const UNSENT_STEP_STATUSES = ["draft", "ready", "approved", "scheduled", "preflight", "blocked", "to_paste", "pasted"] as const;
