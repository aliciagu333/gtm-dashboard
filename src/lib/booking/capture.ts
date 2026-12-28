/**
 * Booking capture (F-S5-10, GC-C3, JOB-20, JOB-23, JOB-25, JOB-29). Called from BP-03e's Gmail
 * check with the booking-tool emails and calendar invitations it found (no extra polling, no new
 * scope). Each message is handled in one exactly-once write keyed by its Gmail message id, so a
 * message seen twice changes nothing; meetings are deduped by the .ics UID.
 *
 * - A recognised booking email creates or updates a meeting. The database trigger on `meetings`
 *   stops the account's sequence and moves it to `meeting` in the same transaction (GC-C3, D169).
 *   The app sends nothing: the founder's own booking tool emails the prospect.
 * - A cancellation is held for 15 minutes: a reschedule often arrives as cancel + new (in either
 *   order, JOB-20). A new booking for the same account within that window turns the pair into
 *   one rescheduled meeting at the new time; otherwise the meeting is cancelled at the next check.
 * - Matching (JOB-25): invitee email, then the prospect's company domain, then the tracking
 *   parameter in the booking link. No match → an unmatched meeting the Owner links by hand.
 * - A forged or unreadable email never makes a meeting; an invitation from any other calendar is
 *   only a suggestion until the Owner presses "Add it".
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { enqueue } from "@/lib/jobs/queue";
import { parseBookingEmail, parseInvitation, domainOf, bookingShaped, type BookingMessageInput, type ParsedBooking, type ParseResult } from "./parse";

export const RESCHEDULE_WINDOW_MS = 15 * 60_000;
export const TEST_WINDOW_MS = 10 * 60_000;
/** A meeting starting within this long of being seen gets its kit job now (F-S5-10). */
export const SAME_DAY_MS = 24 * 60 * 60_000;

export interface CaptureInput {
  ws: string;
  messages: BookingMessageInput[];
  nowMs: number;
  /** The founder's own address (never the invitee). */
  founderAddress?: string | null;
  /** A setup test booking in progress (BOOK.capture.test); read from the workspace when absent. */
  testBooking?: { startedAtMs: number } | null;
}

export interface CaptureResult {
  created: number;
  updated: number;
  cancelled: number;
  unmatched: number;
  suggestions: number;
  rejected: number;
  unknown: number;
  tests: number;
}

const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

interface Match {
  accountId: string | null;
  personId: string | null;
  name: string | null;
}

/** Invitee email, then company domain, then the tracking parameter in the email text (JOB-25). */
export async function matchInvitee(tx: Pick<PgClient, "query">, ws: string, emails: string[], bodyText: string): Promise<Match> {
  const list = [...new Set(emails.map((e) => e.toLowerCase()).filter(Boolean))];
  if (list.length) {
    const r = await tx.query<{ account_id: string; id: string; name: string }>(
      "select account_id, id, name from people where workspace_id = $1 and lower(email) = any($2::text[]) order by created_at limit 1",
      [ws, list],
    );
    if (r.rows[0]) return { accountId: r.rows[0].account_id, personId: r.rows[0].id, name: r.rows[0].name };
    const domains = [...new Set(list.map(domainOf).filter(Boolean))];
    for (const d of domains) {
      const a = await tx.query<{ id: string }>(
        "select id from accounts where workspace_id = $1 and ($2 = domain_norm or $2 like '%.' || domain_norm) order by length(domain_norm) desc limit 1",
        [ws, d],
      );
      if (a.rows[0]) return { accountId: a.rows[0].id, personId: null, name: null };
    }
  }
  const refs = [...bodyText.matchAll(/[?&]utm_content=([a-z0-9]{10,32})\b/g)].map((m) => m[1]);
  if (refs.length) {
    const p = await tx.query<{ account_id: string; id: string; name: string }>(
      "select account_id, id, name from people where workspace_id = $1 and booking_ref = any($2::text[]) limit 1",
      [ws, refs],
    );
    if (p.rows[0]) return { accountId: p.rows[0].account_id, personId: p.rows[0].id, name: p.rows[0].name };
  }
  return { accountId: null, personId: null, name: null };
}

interface MeetingRow {
  id: string;
  account_id: string | null;
  status: string;
  starts_ms: number;
  invitee_email: string | null;
}

async function meetingByUid(tx: PgClient, ws: string, uid: string): Promise<MeetingRow | null> {
  const r = await tx.query<MeetingRow>(
    `select id, account_id, status, (extract(epoch from starts_at) * 1000)::bigint as starts_ms, invitee_email
       from meetings where workspace_id = $1 and (external_id = $2 or $2 = any(external_ids)) limit 1`,
    [ws, uid],
  );
  return r.rows[0] ? { ...r.rows[0], starts_ms: Number(r.rows[0].starts_ms) } : null;
}

const sameParty = `((m.account_id is not null and m.account_id = $2) or ($2 is null and m.account_id is null and lower(m.invitee_email) = lower($3)))`;

/** A meeting of the same party whose cancellation arrived within the window (cancel then new). */
async function pendingCancelPartner(tx: PgClient, ws: string, accountId: string | null, invitee: string | null, atMs: number): Promise<MeetingRow | null> {
  const r = await tx.query<MeetingRow>(
    `select m.id, m.account_id, m.status, (extract(epoch from m.starts_at) * 1000)::bigint as starts_ms, m.invitee_email
       from meetings m
      where m.workspace_id = $1 and ${sameParty}
        and m.status in ('booked','rescheduled') and m.cancel_seen_at is not null
        and abs(extract(epoch from m.cancel_seen_at) * 1000 - $4) <= $5
      order by m.cancel_seen_at desc limit 1`,
    [ws, accountId, invitee ?? "", atMs, RESCHEDULE_WINDOW_MS],
  );
  return r.rows[0] ? { ...r.rows[0], starts_ms: Number(r.rows[0].starts_ms) } : null;
}

/** A live meeting of the same party first seen within the window before a cancel (new then cancel). */
async function recentNewPartner(tx: PgClient, ws: string, cancelled: MeetingRow, atMs: number): Promise<MeetingRow | null> {
  const r = await tx.query<MeetingRow>(
    `select m.id, m.account_id, m.status, (extract(epoch from m.starts_at) * 1000)::bigint as starts_ms, m.invitee_email
       from meetings m
      where m.workspace_id = $1 and m.id <> $6 and ${sameParty}
        and m.status in ('booked','rescheduled') and m.cancel_seen_at is null
        and abs(extract(epoch from m.first_seen_at) * 1000 - $4) <= $5
      order by m.first_seen_at desc limit 1`,
    [ws, cancelled.account_id, cancelled.invitee_email ?? "", atMs, RESCHEDULE_WINDOW_MS, cancelled.id],
  );
  return r.rows[0] ? { ...r.rows[0], starts_ms: Number(r.rows[0].starts_ms) } : null;
}

/** The old meeting moved to `newer`'s time: one meeting, rescheduled, never lost (JOB-20). */
async function mergeReschedule(tx: PgClient, older: MeetingRow, newer: MeetingRow): Promise<void> {
  await tx.query(
    `update meetings set status = 'rescheduled', rescheduled_from = to_timestamp($2::double precision / 1000), cancel_seen_at = null,
            external_ids = (select array(select distinct unnest(external_ids || (select external_ids || external_id from meetings where id = $3))))
      where id = $1`,
    [newer.id, older.starts_ms, older.id],
  );
  await tx.query("update meetings set status = 'cancelled', cancel_reason = 'rescheduled', replaced_by = $2 where id = $1", [older.id, newer.id]);
}

async function storeEmail(
  tx: PgClient,
  ws: string,
  msg: BookingMessageInput,
  p: ParseResult,
  extra: { isTest?: boolean; meetingId?: string | null },
): Promise<void> {
  const tool = p.status === "ok" || p.status === "unknown_format" ? p.tool : p.status === "rejected" ? p.tool : "unknown";
  const kind = p.status === "ok" ? p.kind : "unknown";
  const parsed =
    p.status === "ok"
      ? { uid: p.uid, startsAtMs: p.startsAtMs, endsAtMs: p.endsAtMs, zone: p.zone, source: p.source }
      : {};
  await tx.query(
    `insert into booking_emails (workspace_id, message_id, tool, kind, parsed, parse_status, reject_reason, is_test, meeting_id, received_at)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, ${ts("$10")})
     on conflict (workspace_id, message_id) do nothing`,
    [ws, msg.id, tool, kind, JSON.stringify(parsed), p.status === "not_booking" ? "rejected" : p.status, p.status === "rejected" ? p.reason : null, !!extra.isTest, extra.meetingId ?? null, msg.internalDateMs],
  );
}

type Outcome = keyof CaptureResult | "none";

async function applyBooking(tx: PgClient, ws: string, msg: BookingMessageInput, p: ParsedBooking, nowMs: number, test: { startedAtMs: number } | null): Promise<{ outcome: Outcome; meetingId: string | null; kit: { meetingId: string; startsAtMs: number } | null }> {
  const invitee = p.invitee;
  const existing = await meetingByUid(tx, ws, p.uid);
  const at = msg.internalDateMs;

  if (p.kind === "cancelled") {
    if (!existing) {
      await storeEmail(tx, ws, msg, p, {});
      return { outcome: "none", meetingId: null, kit: null };
    }
    await storeEmail(tx, ws, msg, p, { meetingId: existing.id });
    if (existing.status === "cancelled") return { outcome: "none", meetingId: existing.id, kit: null };
    const partner = await recentNewPartner(tx, ws, existing, at);
    if (partner) {
      await mergeReschedule(tx, existing, partner);
      return { outcome: "updated", meetingId: partner.id, kit: null };
    }
    await tx.query(`update meetings set cancel_seen_at = ${ts("$2")} where id = $1`, [existing.id, at]);
    return { outcome: "none", meetingId: existing.id, kit: null };
  }

  if (existing) {
    await storeEmail(tx, ws, msg, p, { meetingId: existing.id });
    if (existing.starts_ms !== p.startsAtMs || p.kind === "rescheduled") {
      if (existing.starts_ms === p.startsAtMs && existing.status !== "cancelled") return { outcome: "none", meetingId: existing.id, kit: null };
      await tx.query(
        `update meetings set starts_at = ${ts("$2")}, ends_at = ${ts("$3")}, attendee_tz = coalesce($4, attendee_tz),
                status = 'rescheduled', rescheduled_from = starts_at, cancel_seen_at = null, cancel_reason = null
          where id = $1`,
        [existing.id, p.startsAtMs, p.endsAtMs, p.zone],
      );
      return { outcome: "updated", meetingId: existing.id, kit: sameDay(p.startsAtMs, nowMs) ? { meetingId: existing.id, startsAtMs: p.startsAtMs } : null };
    }
    return { outcome: "none", meetingId: existing.id, kit: null };
  }

  const match = await matchInvitee(tx, ws, invitee ? [invitee] : p.attendees, msg.bodyText ?? "");
  if (test && !match.accountId && at >= test.startedAtMs && at <= test.startedAtMs + TEST_WINDOW_MS) {
    await storeEmail(tx, ws, msg, p, { isTest: true });
    return { outcome: "tests", meetingId: null, kit: null };
  }

  const partner = await pendingCancelPartner(tx, ws, match.accountId, invitee, at);
  if (partner) {
    await storeEmail(tx, ws, msg, p, { meetingId: partner.id });
    await tx.query(
      `update meetings set starts_at = ${ts("$2")}, ends_at = ${ts("$3")}, attendee_tz = coalesce($4, attendee_tz), status = 'rescheduled',
              rescheduled_from = starts_at, cancel_seen_at = null, external_ids = array_append(external_ids, $5)
        where id = $1`,
      [partner.id, p.startsAtMs, p.endsAtMs, p.zone, p.uid],
    );
    return { outcome: "updated", meetingId: partner.id, kit: sameDay(p.startsAtMs, nowMs) ? { meetingId: partner.id, startsAtMs: p.startsAtMs } : null };
  }

  const ins = await tx.query<{ id: string }>(
    `insert into meetings (workspace_id, account_id, person_id, people, invitee_email, starts_at, ends_at, attendee_tz, booking_source, external_id, status, first_seen_at)
     values ($1, $2, $3, $4::uuid[], $5, ${ts("$6")}, ${ts("$7")}, $8, $9, $10, $11, ${ts("$12")})
     returning id`,
    [ws, match.accountId, match.personId, match.personId ? [match.personId] : [], invitee, p.startsAtMs, p.endsAtMs, p.zone, p.tool, p.uid, p.kind === "rescheduled" ? "rescheduled" : "booked", at],
  );
  const meetingId = ins.rows[0].id;
  await storeEmail(tx, ws, msg, p, { meetingId });
  return {
    outcome: match.accountId ? "created" : "unmatched",
    meetingId,
    kit: sameDay(p.startsAtMs, nowMs) ? { meetingId, startsAtMs: p.startsAtMs } : null,
  };
}

function sameDay(startsAtMs: number, nowMs: number): boolean {
  return startsAtMs > nowMs && startsAtMs - nowMs <= SAME_DAY_MS;
}

async function applyInvitation(tx: PgClient, ws: string, msg: BookingMessageInput, founder: string | null): Promise<Outcome> {
  const inv = parseInvitation(msg, { founderAddress: founder });
  if (!inv) return "none";
  if (await meetingByUid(tx, ws, inv.uid)) return "none";
  const r = await tx.query<{ account_id: string; id: string; name: string }>(
    "select account_id, id, name from people where workspace_id = $1 and lower(email) = any($2::text[]) order by created_at limit 1",
    [ws, inv.attendees],
  );
  if (!r.rows[0]) return "none"; // not about a prospect: nothing is stored
  const p = r.rows[0];
  const ins = await tx.query(
    `insert into meeting_suggestions (workspace_id, message_id, external_id, account_id, person_id, starts_at, ends_at, attendee_tz, text)
     values ($1, $2, $3, $4, $5, ${ts("$6")}, ${ts("$7")}, $8, $9)
     on conflict (workspace_id, message_id) do nothing returning id`,
    [ws, msg.id, inv.uid, p.account_id, p.id, inv.startsAtMs, inv.endsAtMs, inv.zone, `Looks like a meeting with ${p.name} — add it?`],
  );
  return ins.rows.length ? "suggestions" : "none";
}

async function readTest(db: Db, ws: string): Promise<{ startedAtMs: number } | null> {
  const r = await db.query<{ ms: number | null }>("select (extract(epoch from booking_test_started_at) * 1000)::bigint as ms from workspaces where id = $1", [ws]);
  const ms = r.rows[0]?.ms;
  return ms === null || ms === undefined ? null : { startedAtMs: Number(ms) };
}

/**
 * Which messages the Gmail check fetches in full for the capture: booking-tool emails (genuine
 * or forged) and calendar invitations. Nothing else in the inbox is read further or stored.
 */
export function isBookingCandidate(msg: Pick<BookingMessageInput, "headers" | "id" | "threadId" | "labelIds" | "internalDateMs" | "snippet">): boolean {
  if (bookingShaped(msg as BookingMessageInput)) return true;
  const subject = msg.headers.subject ?? "";
  if (/^\s*(updated invitation|invitation|new event|invitation from)\b/i.test(subject)) return true;
  return /text\/calendar/i.test(msg.headers["content-type"] ?? "");
}

/** A booking-tool email the capture failed on: kept as "unknown format" for the health line. */
export async function recordUnreadableBooking(db: Db, ws: string, msg: BookingMessageInput): Promise<void> {
  if (!bookingShaped(msg)) return;
  await db.writeOnce(`booking.unreadable:${ws}:${msg.id}`, async (tx) => {
    await storeEmail(tx, ws, msg, { status: "unknown_format", tool: "calendly" }, {});
  });
}

/** Message ids the capture already handled (so the Gmail check does not fetch them again). */
export async function knownBookingIds(db: Db, ws: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const r = await db.query<{ id: string }>(
    `select message_id as id from booking_emails where workspace_id = $1 and message_id = any($2::text[])
     union select message_id from meeting_suggestions where workspace_id = $1 and message_id = any($2::text[])`,
    [ws, ids],
  );
  return new Set(r.rows.map((x) => x.id));
}

/** Cancellations older than the reschedule window with no new booking become cancelled. */
export async function finalizeCancellations(db: Db, ws: string, nowMs: number): Promise<number> {
  const due = await db.query<{ id: string; seen: string }>(
    "select id, cancel_seen_at::text as seen from meetings where workspace_id = $1 and cancel_seen_at is not null and status in ('booked','rescheduled') and extract(epoch from cancel_seen_at) * 1000 < $2",
    [ws, nowMs - RESCHEDULE_WINDOW_MS],
  );
  let n = 0;
  for (const m of due.rows) {
    const w = await db.writeOnce(`booking.cancel:${m.id}:${m.seen}`, async (tx) => {
      const u = await tx.query<{ id: string }>(
        "update meetings set status = 'cancelled', cancel_reason = 'cancelled_by_invitee' where id = $1 and status in ('booked','rescheduled') and cancel_seen_at is not null returning id",
        [m.id],
      );
      if (u.rows.length) await tx.query("select audit_append($1, 'system', null, 'booking.cancelled', $2, '{}'::jsonb)", [ws, m.id]);
      return u.rows.length;
    });
    n += w.result ?? 0;
  }
  return n;
}

export async function captureBookingEmails(db: Db, input: CaptureInput): Promise<CaptureResult> {
  const out: CaptureResult = { created: 0, updated: 0, cancelled: 0, unmatched: 0, suggestions: 0, rejected: 0, unknown: 0, tests: 0 };
  const founder = input.founderAddress ?? null;
  const test = input.testBooking === undefined ? await readTest(db, input.ws) : input.testBooking;
  const seen = new Set<string>();
  const kits: { meetingId: string; startsAtMs: number }[] = [];
  for (const msg of input.messages) {
    if (seen.has(msg.id)) continue;
    seen.add(msg.id);
    let p: ParseResult;
    try {
      p = parseBookingEmail(msg, { founderAddress: founder });
    } catch {
      p = { status: "unknown_format", tool: "calendly" };
    }
    const w = await db.writeOnce(`booking:${input.ws}:${msg.id}`, async (tx) => {
      if (p.status === "not_booking") return { outcome: await applyInvitation(tx, input.ws, msg, founder), meetingId: null, kit: null };
      if (p.status === "rejected") {
        await storeEmail(tx, input.ws, msg, p, {});
        return { outcome: "rejected" as Outcome, meetingId: null, kit: null };
      }
      if (p.status === "unknown_format") {
        await storeEmail(tx, input.ws, msg, p, {});
        return { outcome: "unknown" as Outcome, meetingId: null, kit: null };
      }
      const r = await applyBooking(tx, input.ws, msg, p, input.nowMs, test);
      await tx.query("select audit_append($1, 'system', null, $2, $3, $4::jsonb)", [
        input.ws,
        `booking.captured`,
        r.meetingId,
        JSON.stringify({ kind: p.kind, tool: p.tool, outcome: r.outcome }),
      ]);
      return r;
    });
    if (!w.applied || !w.result) continue;
    const o = w.result.outcome;
    if (o !== "none") out[o] += 1;
    if (w.result.kit) kits.push(w.result.kit);
  }
  out.cancelled += await finalizeCancellations(db, input.ws, input.nowMs);
  // Same-day meetings get their kit job within 15 minutes; BP-17 owns the handler (D510).
  for (const k of kits) {
    await enqueue(db, { ws: input.ws, kind: "meeting_kit", payload: { meetingId: k.meetingId, startsAtMs: k.startsAtMs }, runAfterMs: input.nowMs });
  }
  return out;
}
