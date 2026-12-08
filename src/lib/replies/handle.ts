/**
 * BP-15 reply handling (GC-C1, GC-C2, GC-C4, GC-J6, D101, D108, D169). For each captured reply:
 *  - the stop already happened: the reply insert cancelled the account's unsent steps (BP-03e and
 *    BP-07 triggers) and moved the account in_sequence -> replied (BP-15 trigger). A reply BP-03e
 *    stored without an account is matched here (EM-35) and gets the same stop;
 *  - triage (code net first, then the quarantined model only when "Sort replies with AI" is on);
 *  - an opt-out or "not interested" is suppressed in the same pass, with no card and no note;
 *  - an auto-reply (headers only) pauses that contact's steps until the return date + 2 days;
 *  - otherwise a card waits in Needs you, with a reviewed draft when the rule allows one;
 *  - positive replies and meeting requests alert the Owner in the app and the browser (GC-J6).
 * Nothing here sends or approves. Handling is idempotent (JOB-28): one handler per reply at a
 * time, and the final write only applies to a reply still in the state it was read in.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { CallModelDeps } from "../ai/client";
import type { Suppressor, SuppressionReason } from "../contracts/suppression";
import type { ReplyIntent } from "../contracts/enums";
import { triageReply, isOptOutIntent, type TriageResult } from "./triage";
import { draftReply, type DraftResult } from "./drafter";
import { returnDateFrom, oooResumeDate } from "./ooo";
import { matchReplyAccount } from "./match";
import { bookingUrlForDraft } from "./booking";
import { aiSortingOn, hasTable, loadReply, loadReplies, notifyChanged, UNSENT_STEP_STATUSES, type ReplyRow } from "./store";

export interface BrowserAlert {
  title: string;
  /** In-app path to the reply card; never the reply text. */
  link: string;
  replyId: string;
}

export interface ReplyDeps {
  ai: CallModelDeps;
  suppressor: Suppressor;
  nowMs: number;
  zone: string;
  bookingUrl: string | null;
  /** The browser notification while the app is open (GC-J6). */
  notifyBrowser?: (n: BrowserAlert) => void;
}

export interface HandleResult {
  replyId: string;
  status: string;
  intent: ReplyIntent | null;
  suppressed: boolean;
  draftId: string | null;
  alerted: boolean;
  resumeOn: string | null;
}

export const POSITIVE_ALERT_INTENTS: readonly ReplyIntent[] = ["meeting_request", "interested"];
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;
const inflight = new Map<string, Promise<HandleResult>>();

function unchanged(r: ReplyRow): HandleResult {
  return { replyId: r.id, status: r.status, intent: r.intent, suppressed: false, draftId: null, alerted: false, resumeOn: null };
}

/** The last message we sent this person (or the account): what the drafter may read. */
async function lastSent(db: Pick<PgClient, "query">, r: ReplyRow): Promise<{ subject: string; body: string } | null> {
  if (!(await hasTable(db, "message_bodies")) || !(await hasTable(db, "sequence_steps"))) return null;
  const q = await db.query<{ subject: string; body: string }>(
    `select mb.subject, mb.body from message_bodies mb join sequence_steps st on st.id = mb.step_id
      where st.status in ('sent','marked_sent') and (st.id = $1 or st.person_id = $2)
      order by st.sent_at desc nulls last, mb.version desc limit 1`,
    [r.stepId, r.personId],
  );
  return q.rows[0] ?? null;
}

/** A reply BP-03e stored without an account: match it, and stop that account like any reply. */
async function matchAndStop(db: Db, r: ReplyRow): Promise<ReplyRow> {
  if (r.accountId) return r;
  let inReplyTo: string | null = null;
  if (r.sendId) {
    const s = await db.query<{ message_id: string | null }>("select message_id from sends where id = $1", [r.sendId]);
    inReplyTo = s.rows[0]?.message_id ?? null;
  }
  const m = await matchReplyAccount(db, r.ws, { from: r.from, threadId: r.threadId, inReplyTo, references: [] });
  if (!m) return r;
  const steps = await hasTable(db, "sequence_steps");
  await db.writeOnce(`reply.match:${r.id}`, async (tx) => {
    await tx.query("update replies set account_id = $2 where id = $1 and account_id is null", [r.id, m.accountId]);
    if (r.auto) return;
    if (steps) {
      await tx.query(
        `update sequence_steps st set status = 'cancelled', cancel_reason = 'reply'
          where st.workspace_id = $1 and st.status = any($3::text[])
            and st.sequence_id in (select s.id from sequences s where s.account_id = $2)`,
        [r.ws, m.accountId, [...UNSENT_STEP_STATUSES]],
      );
    }
    await tx.query("update accounts set status = 'replied', status_reason = 'reply captured' where id = $1 and status = 'in_sequence'", [m.accountId]);
  });
  return { ...r, accountId: m.accountId };
}

async function suppressAll(deps: ReplyDeps, r: ReplyRow, reason: SuppressionReason): Promise<boolean> {
  const emails = new Set([r.from, r.personEmail].filter((e): e is string => !!e).map((e) => (/<([^>]+)>/.exec(e)?.[1] ?? e).trim().toLowerCase()));
  try {
    for (const email of emails) await deps.suppressor.suppress(r.ws, { email }, reason);
    return true;
  } catch {
    // Not suppressed yet (e.g. the suppression writer is not built): the reply stays in Needs you
    // so the Owner sees it; the account is already stopped by the reply itself.
    return false;
  }
}

async function handleOnce(db: Db, replyId: string, deps: ReplyDeps): Promise<HandleResult> {
  let r = await loadReply(db, replyId);
  if (!r) return { replyId, status: "missing", intent: null, suppressed: false, draftId: null, alerted: false, resumeOn: null };
  const aiOn = await aiSortingOn(db);
  const resort = r.status === "needs_owner" && r.intent === null && aiOn && !r.auto;
  if (r.status !== "captured" && !resort) return unchanged(r);
  const readFrom = r.status;
  r = await matchAndStop(db, r);

  const t: TriageResult = await triageReply({ text: r.body, auto: r.auto, aiOn }, { ai: deps.ai });
  if (resort && t.intent === null) return unchanged(r);

  // Opt-out / not interested: suppressed in this pass, no card, no closing note (D101, AI-33).
  if (t.optOut) {
    const done = await suppressAll(deps, r, t.intent === "unsubscribe" ? "reply_opt_out" : "not_interested");
    const status = done ? "handled" : "needs_owner";
    await finalWrite(db, r, readFrom, { intent: t.intent, intentBy: t.intentBy, status, nowMs: deps.nowMs });
    notifyChanged(["replies"], [r.id]);
    return { replyId: r.id, status, intent: t.intent, suppressed: done, draftId: null, alerted: false, resumeOn: null };
  }

  // Auto-reply by headers (GC-C2): pause only this contact until the return date + 2 days.
  if (r.auto) {
    const resumeOn = oooResumeDate({ receivedAtMs: r.receivedAtMs, returnDate: returnDateFrom(t.newText, r.receivedAtMs, deps.zone), zone: deps.zone });
    await finalWrite(db, r, readFrom, { intent: "out_of_office", intentBy: "code", status: "handled", nowMs: deps.nowMs, resumeOn });
    notifyChanged(["replies", "sequence_steps"], [r.id]);
    return { replyId: r.id, status: "handled", intent: "out_of_office", suppressed: false, draftId: null, alerted: false, resumeOn };
  }

  // A human reply: a card for the Owner, with a reviewed draft when the rule allows one.
  let draft: DraftResult | null = null;
  if (t.draftAllowed && t.intent) {
    draft = await draftReply({ intent: t.intent, fields: t.fields, lastSent: await lastSent(db, r), cards: [], bookingUrl: await bookingUrlForDraft(db, { ws: r.ws, personId: r.personId, intent: t.intent, given: deps.bookingUrl }) }, { ai: deps.ai });
  }
  const drafted = draft?.status === "drafted" ? draft : null;
  const alert = t.intent !== null && POSITIVE_ALERT_INTENTS.includes(t.intent);
  const status = drafted ? "waiting_owner" : "needs_owner";
  const out = await finalWrite(db, r, readFrom, { intent: t.intent, intentBy: t.intentBy, status, nowMs: deps.nowMs, draft: drafted, alert });
  if (out.alerted && deps.notifyBrowser) deps.notifyBrowser(browserAlert(r, t.intent));
  notifyChanged(["replies", "reply_drafts", "notifications_outbox"], [r.id]);
  return { replyId: r.id, status, intent: t.intent, suppressed: false, draftId: out.draftId, alerted: out.alerted, resumeOn: null };
}

function alertTitle(r: ReplyRow, intent: ReplyIntent | null): string {
  const who = r.personName ?? "Someone";
  const where = r.company ? ` at ${r.company}` : "";
  return intent === "meeting_request" ? `${who}${where} wants to meet` : `${who}${where} replied with interest`;
}

function browserAlert(r: ReplyRow, intent: ReplyIntent | null): BrowserAlert {
  return { title: alertTitle(r, intent), link: `/?reply=${r.id}`, replyId: r.id };
}

/** One transaction: the reply's label and status, the pause, the draft and the alerts. */
async function finalWrite(
  db: Db,
  r: ReplyRow,
  readFrom: string,
  w: { intent: ReplyIntent | null; intentBy: string; status: string; nowMs: number; resumeOn?: string; draft?: Extract<DraftResult, { status: "drafted" }> | null; alert?: boolean },
): Promise<{ draftId: string | null; alerted: boolean }> {
  const steps = await hasTable(db, "sequence_steps");
  const bodies = await hasTable(db, "message_bodies");
  const outbox = await hasTable(db, "notifications_outbox");
  const res = await db.writeOnce(`reply.handle:${r.id}:${readFrom}:${w.status}`, async (tx) => {
    const u = await tx.query<{ id: string }>(
      `update replies set intent = coalesce($3, intent), intent_by = $4, status = $5, handled_at = ${ts("$6")}, resume_on = $7::date
        where id = $1 and status = $2 returning id`,
      [r.id, readFrom, w.intent, w.intentBy === "none" ? null : w.intentBy, w.status, w.nowMs, w.resumeOn ?? null],
    );
    if (!u.rows.length) return { draftId: null, alerted: false };
    if (w.resumeOn && steps && r.personId) {
      // Remember each step's state so it resumes as it was (GC-C2).
      await tx.query(
        `update sequence_steps set cancel_reason = 'ooo:' || status, status = 'blocked'
          where workspace_id = $1 and person_id = $2 and status in ('ready','approved','scheduled')`,
        [r.ws, r.personId],
      );
    }
    let draftId: string | null = null;
    if (w.draft) {
      const d = await tx.query<{ id: string }>(
        `insert into reply_drafts (workspace_id, reply_id, intent, action, decision, version, status, review, review_notes, claim_ids)
         values ($1, $2, $3, $4, $5, 1, $6, $7, $8::jsonb, $9) on conflict do nothing returning id`,
        [r.ws, r.id, w.intent, w.draft.action, w.draft.decision.slice(0, 300), w.draft.review === "ok" ? "draft" : "held", w.draft.review, JSON.stringify(w.draft.reviewNotes), w.draft.claimIds],
      );
      draftId = d.rows[0]?.id ?? null;
      if (draftId && bodies) {
        await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author, claim_ids) values ($1, $2, 1, $3, $4, 'agent', $5)", [
          r.ws,
          draftId,
          r.subject ? (/^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`) : "",
          w.draft.body,
          w.draft.claimIds,
        ]);
      }
    }
    let alerted = false;
    if (w.alert && outbox) {
      const payload = JSON.stringify({
        kind: w.intent === "meeting_request" ? "meeting_request" : "reply_positive",
        replyId: r.id,
        accountId: r.accountId,
        title: alertTitle(r, w.intent),
        link: `/?reply=${r.id}`,
      });
      for (const channel of ["in_app", "browser"]) {
        await tx.query(
          `insert into notifications_outbox (workspace_id, type, channel, payload, safety, created_at) values ($1, $2, $3, $4::jsonb, false, ${ts("$5")})`,
          [r.ws, w.intent === "meeting_request" ? "meeting_request" : "reply_positive", channel, payload, w.nowMs],
        );
      }
      alerted = true;
    }
    return { draftId, alerted };
  });
  return res.result ?? { draftId: null, alerted: false };
}

/** Handle one captured reply. Concurrent calls for the same reply share one run (JOB-28). */
export function handleReply(db: Db, replyId: string, deps: ReplyDeps): Promise<HandleResult> {
  const running = inflight.get(replyId);
  if (running) return running;
  const p = handleOnce(db, replyId, deps).finally(() => inflight.delete(replyId));
  inflight.set(replyId, p);
  return p;
}

/** Steps paused by an out-of-office reply resume on their date, as they were (GC-C2). */
export async function resumeOooSteps(db: Db, nowMs: number, zone: string): Promise<number> {
  if (!(await hasTable(db, "sequence_steps"))) return 0;
  const res = await db.writeOnce(`reply.ooo-resume:${nowMs}`, async (tx) => {
    const u = await tx.query<{ id: string }>(
      `update sequence_steps st set status = substr(st.cancel_reason, 5), cancel_reason = null
        where st.status = 'blocked' and st.cancel_reason like 'ooo:%'
          and exists (select 1 from replies r where r.person_id = st.person_id and r.resume_on is not null
                      and r.resume_on <= (${ts("$1")} at time zone $2)::date)
          and not exists (select 1 from replies h left join people p on p.id = h.person_id
                          join sequences s on s.id = st.sequence_id
                          where coalesce(h.account_id, p.account_id) = s.account_id and not h.is_auto_reply)
        returning st.id`,
      [nowMs, zone],
    );
    return u.rows.length;
  });
  return res.result ?? 0;
}

/** A scheduled run (and each reply check): every captured reply, plus waiting ones once AI is on. */
export async function processCapturedReplies(db: Db, deps: ReplyDeps): Promise<HandleResult[]> {
  const aiOn = await aiSortingOn(db);
  const rows = await loadReplies(db, aiOn ? "(r.status = 'captured' or (r.status = 'needs_owner' and r.intent is null and not r.is_auto_reply))" : "r.status = 'captured'");
  await heartbeat(db, deps.nowMs);
  const out: HandleResult[] = [];
  for (const r of rows) {
    const h = await handleReply(db, r.id, deps);
    if (h.status !== r.status || h.intent !== r.intent) out.push(h);
  }
  return out;
}

/** JOB-43: each run leaves a heartbeat on the reply job, so a silent job is noticed. */
async function heartbeat(db: Db, nowMs: number): Promise<void> {
  const ws = (await db.query<{ id: string }>("select id from workspaces order by created_at limit 1")).rows[0]?.id;
  if (!ws) return;
  await db.writeInfra(`reply.heartbeat:${nowMs}:${crypto.randomUUID()}`, async (tx) => {
    const j = await tx.query<{ id: string }>(
      `insert into jobs (workspace_id, kind, idempotency_key, run_after, status) values ($1, 'reply_triage', 'reply_triage', ${ts("$2")}, 'done')
       on conflict (workspace_id, idempotency_key) do update set run_after = excluded.run_after returning id`,
      [ws, nowMs],
    );
    await tx.query(`insert into job_heartbeats (job_id, at, note) values ($1, ${ts("$2")}, 'reply run')`, [j.rows[0].id, nowMs]);
  });
}

export { isOptOutIntent };
