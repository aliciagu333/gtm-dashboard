/**
 * BP-09: what the approval functions read about a sequence, inside or outside a transaction.
 * Everything comes from stored rows (UI-10): the client only ever names a sequence and a version.
 */
import type { PgClient } from "../db/client";
import { unusualReasons, type UnusualReason } from "./unusual";
import type { ApprovableState } from "./policy";
import type { BulkFacts } from "./rules";

type Q = Pick<PgClient, "query">;

/**
 * Run several reads in one read-only transaction. In the browser PGlite flushes to IndexedDB
 * after every plain query; a batch of reads (the bulk bar, a card's approval view) in one
 * transaction flushes once, which keeps Approve all and the deck responsive. Inside a
 * transaction already (a tx client), the reads run as they are.
 */
export async function readTx<T>(db: Q, fn: (q: Q) => Promise<T>): Promise<T> {
  const raw = (db as { raw?: PgClient }).raw;
  if (!raw || typeof raw.transaction !== "function") return fn(db);
  return raw.transaction(async (tx) => {
    await tx.query("set transaction read only");
    return fn(tx);
  });
}

/** A step that has left (or is leaving) the building: nothing about it can be undone. */
export const SENT_STATUSES = ["sending", "sent", "send_unknown", "pasted", "marked_sent"] as const;
const SENT = new Set<string>(SENT_STATUSES);
const DONE = new Set<string>(["cancelled", "failed_not_sent"]);

export interface StepFact {
  id: string;
  stepNo: number;
  channel: string;
  status: string;
  dayOffset: number;
  personId: string | null;
  personName: string | null;
  email: string | null;
  emailStatus: string | null;
  title: string | null;
  region: string | null;
  scheduledFor: string | null;
  unusualReasons: string[];
}

export interface LiveApprovalRow {
  id: string;
  content_hash: string;
  subject_version: number;
  method: "single" | "bulk";
  bulk_batch_id: string | null;
  created_at: string;
}

export interface SequenceFacts {
  ws: string;
  sequenceId: string;
  accountId: string;
  version: number;
  seqStatus: string;
  accountStatus: string;
  company: string;
  name: string;
  segmentId: string | null;
  regulated: boolean;
  steps: StepFact[];
  live: LiveApprovalRow | null;
  evidenceOpened: boolean;
  unusual: UnusualReason[];
  state: ApprovableState;
  /** BP-25 (D582): the account is snoozed (until a signal, or a date still ahead). */
  snoozed: boolean;
  /** BP-25 (D583): the latest card has neither What argues against nor None found. */
  againstMissing: boolean;
}

export function stateOf(steps: StepFact[], live: boolean): ApprovableState {
  const unsent = steps.filter((s) => !SENT.has(s.status) && !DONE.has(s.status));
  if (live) return "approved";
  if (unsent.length === 0) return steps.some((s) => SENT.has(s.status)) ? "sent" : "not_ready";
  if (unsent.every((s) => s.status === "ready")) return "ready";
  if (unsent.every((s) => s.status === "ready" || s.status === "blocked") && unsent.some((s) => s.status === "blocked")) return "blocked_after_edit";
  return "not_ready";
}

export async function loadSequenceFacts(db: Q, ws: string, sequenceId: string): Promise<SequenceFacts | null> {
  const s = await db.query<{
    id: string; version: number; status: string; account_id: string; a_status: string; domain_norm: string; name: string; segment_id: string | null; regulated: boolean;
    snoozed: boolean; against_missing: boolean;
  }>(
    `select s.id, s.version, s.status, s.account_id, a.status as a_status, a.domain_norm, a.name, a.segment_id, w.regulated,
            (a.snooze_signal or coalesce(a.snoozed_until > now(), false)) as snoozed,
            not coalesce((select h.against_claim is not null or h.against_none_found from account_hypotheses h
                           where h.account_id = a.id order by h.created_at desc, h.id desc limit 1), false) as against_missing
       from sequences s join accounts a on a.id = s.account_id join workspaces w on w.id = s.workspace_id
      where s.id = $1 and s.workspace_id = $2`,
    [sequenceId, ws],
  );
  const seq = s.rows[0];
  if (!seq) return null;
  const st = await db.query<{
    id: string; step_no: number; channel: string; status: string; day_offset: number; person_id: string | null; name: string | null; email: string | null;
    email_status: string | null; title: string | null; region: string | null; scheduled_for: string | null; unusual_reasons: string[] | null;
  }>(
    `select st.id, st.step_no, st.channel, st.status, st.day_offset, st.person_id, p.name, p.email, p.email_status, p.title, p.region,
            st.scheduled_for::text as scheduled_for, st.unusual_reasons
       from sequence_steps st left join people p on p.id = st.person_id
      where st.sequence_id = $1 order by st.step_no, st.id`,
    [sequenceId],
  );
  const steps: StepFact[] = st.rows.map((x) => ({
    id: x.id,
    stepNo: Number(x.step_no),
    channel: x.channel,
    status: x.status,
    dayOffset: Number(x.day_offset),
    personId: x.person_id,
    personName: x.name,
    email: x.email,
    emailStatus: x.email_status,
    title: x.title,
    region: x.region,
    scheduledFor: x.scheduled_for,
    unusualReasons: x.unusual_reasons ?? [],
  }));
  const liveQ = await db.query<LiveApprovalRow>(
    `select id, content_hash, subject_version, method, bulk_batch_id, created_at::text as created_at from approvals
      where subject_type = 'sequence' and subject_id = $1 and undone_at is null`,
    [sequenceId],
  );
  const live = liveQ.rows[0] ?? null;
  const ev = await db.query("select 1 from review_actions where subject_id = $1 and subject_version = $2 and opened_evidence", [sequenceId, seq.version]);
  const unusual = unusualReasons(await unusualFacts(db, ws, seq.id, seq.account_id, seq.segment_id, steps));
  return {
    ws,
    sequenceId,
    accountId: seq.account_id,
    version: Number(seq.version),
    seqStatus: seq.status,
    accountStatus: seq.a_status,
    company: seq.domain_norm,
    name: seq.name,
    segmentId: seq.segment_id,
    regulated: !!seq.regulated,
    steps,
    live,
    evidenceOpened: ev.rows.length > 0,
    unusual,
    state: stateOf(steps, !!live),
    snoozed: !!seq.snoozed,
    againstMissing: !!seq.against_missing,
  };
}

const claimIdOf = (e: string): string => e.replace(/^\d+:/, "");

async function claimFieldsOf(db: Q, sequenceIds: string[]): Promise<string[]> {
  if (sequenceIds.length === 0) return [];
  const r = await db.query<{ claim_ids: string[] | null }>(
    `select b.claim_ids from sequence_steps st
       join lateral (select claim_ids from message_bodies m where m.step_id = st.id order by m.version desc, m.created_at desc, m.id desc limit 1) b on true
      where st.sequence_id = any($1::uuid[])`,
    [sequenceIds],
  );
  const ids = [...new Set(r.rows.flatMap((x) => (x.claim_ids ?? []).map(claimIdOf)).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  if (ids.length === 0) return [];
  const f = await db.query<{ field: string | null }>("select distinct field from evidence_claims where id = any($1::uuid[])", [ids]);
  return f.rows.map((x) => x.field ?? "unknown");
}

async function unusualFacts(db: Q, ws: string, sequenceId: string, accountId: string, segmentId: string | null, steps: StepFact[]) {
  const bodies = await db.query<{ body: string; subject: string }>(
    `select b.body, b.subject from sequence_steps st
       join lateral (select body, subject from message_bodies m where m.step_id = st.id order by m.version desc, m.created_at desc, m.id desc limit 1) b on true
      where st.sequence_id = $1`,
    [sequenceId],
  );
  const approvedSeqs = await db.query<{ subject_id: string }>(
    "select distinct subject_id from approvals where workspace_id = $1 and subject_type = 'sequence' and subject_id <> $2",
    [ws, sequenceId],
  );
  const segmentNew =
    segmentId !== null &&
    (
      await db.query(
        `select 1 from approvals ap join sequences s on s.id = ap.subject_id join accounts a on a.id = s.account_id
          where ap.subject_type = 'sequence' and a.segment_id = $1 and a.id <> $2 limit 1`,
        [segmentId, accountId],
      )
    ).rows.length === 0;
  const person = steps.find((s) => s.personId)?.personId ?? null;
  const firstTouch =
    person === null ||
    (await db.query("select 1 from sequence_steps where person_id = $1 and status = any($2::text[]) limit 1", [person, [...SENT_STATUSES]])).rows.length === 0;
  const first = steps.find((s) => s.personId) ?? null;
  const mb = await db.query<{ address: string }>("select address from mailboxes where workspace_id = $1 order by connected_at nulls last, id limit 1", [ws]);
  let mailboxDomainHasSent = true;
  if (mb.rows[0]) {
    const domain = mb.rows[0].address.split("@")[1]?.toLowerCase() ?? "";
    mailboxDomainHasSent =
      (
        await db.query(
          "select 1 from sends sd join mailboxes m on m.id = sd.mailbox_id where m.workspace_id = $1 and lower(split_part(m.address, '@', 2)) = $2 and sd.status = 'sent' limit 1",
          [ws, domain],
        )
      ).rows.length > 0;
  }
  return {
    segmentNew,
    claimFields: await claimFieldsOf(db, [sequenceId]),
    knownClaimFields: await claimFieldsOf(db, approvedSeqs.rows.map((x) => x.subject_id)),
    recipientTitle: first?.title ?? null,
    firstTouch,
    recipientRegion: first?.region ?? null,
    bodies: bodies.rows.map((b) => `${b.subject}\n${b.body}`),
    inboundInfluenced: steps.some((s) => s.unusualReasons.includes("inbound_influenced")),
    mailboxDomainHasSent,
  };
}

const DAY = 86_400_000;

/** Fit facts for bulk approve (GC-A4, GC-A5), read from criterion_checks and the latest hypothesis. */
export async function loadBulkFacts(db: Q, f: SequenceFacts, nowMs: number): Promise<BulkFacts> {
  const checks = await db.query<{ state: string; required: boolean; label: string; claim_id: string | null }>(
    `select distinct on (k.criterion_id) k.state, c.required, c.label, k.claim_id
       from criterion_checks k join icp_criteria c on c.id = k.criterion_id
      where k.account_id = $1
      order by k.criterion_id, k.checked_at desc, k.updated_at desc`,
    [f.accountId],
  );
  const met = checks.rows.filter((c) => c.state === "met" && c.claim_id).length;
  const requiredMet = checks.rows.filter((c) => c.required).every((c) => c.state === "met");
  const compliance = checks.rows.find((c) => /complian/i.test(c.label));
  const h = await db.query<{ them: string | null; now_claim: string | null; them_src: string | null; now_src: string | null; published_ms: number | null }>(
    `select h.why_them_claim as them, h.why_now_claim as now_claim, ct.source_id as them_src, cn.source_id as now_src,
            (extract(epoch from coalesce(sn.published_at, sn.fetched_at)) * 1000)::float8 as published_ms
       from account_hypotheses h
       left join evidence_claims ct on ct.id = h.why_them_claim
       left join evidence_claims cn on cn.id = h.why_now_claim
       left join sources sn on sn.id = cn.source_id
      where h.account_id = $1 order by h.created_at desc, h.id desc limit 1`,
    [f.accountId],
  );
  const hyp = h.rows[0];
  const published = hyp?.published_ms === null || hyp?.published_ms === undefined ? NaN : Number(hyp.published_ms);
  const edited = await db.query(
    `select 1 from message_bodies m join sequence_steps st on st.id = m.step_id
      where st.sequence_id = $1 and m.author not in ('agent','owner','founder') limit 1`,
    [f.sequenceId],
  );
  return {
    kind: "sequence",
    met,
    requiredMet,
    triggerAgeDays: Number.isFinite(published) ? Math.max(0, Math.floor((nowMs - published) / DAY)) : null,
    regulated: f.regulated,
    whyThemSourced: !!hyp?.them_src,
    whyNowSourced: !!hyp?.now_src,
    complianceKnown: !compliance || compliance.state !== "unknown",
    newSegment: f.unusual.includes("new_segment"),
    editedByOthers: edited.rows.length > 0,
    unusual: f.unusual.filter((u) => u !== "new_segment"),
  };
}
