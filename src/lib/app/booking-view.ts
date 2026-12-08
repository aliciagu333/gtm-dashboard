/**
 * BP-16 screen data: what the booking screens read (loaded on demand, UI-92). Writes go through
 * src/lib/booking/actions.ts (the action wrapper); nothing here sends anything to a prospect.
 */
import type { Db } from "@/lib/db/open";
import { bookingUrlOf, bookingCaptureHealth, type CaptureHealth } from "@/lib/booking/actions";
import { meetingTimes } from "@/lib/booking/time";

export interface SuggestionItem {
  id: string;
  text: string;
  when: string;
}

export interface UnmatchedItem {
  id: string;
  invitee: string | null;
  when: string;
}

export interface AccountOption {
  id: string;
  name: string;
  domain: string;
}

export interface MeetingsToCheck {
  suggestions: SuggestionItem[];
  unmatched: UnmatchedItem[];
  accounts: AccountOption[];
}

export async function loadMeetingsToCheck(db: Db, ws: string, founderZone: string): Promise<MeetingsToCheck> {
  const s = await db.query<{ id: string; text: string; ms: number }>(
    "select id, text, (extract(epoch from starts_at) * 1000)::bigint as ms from meeting_suggestions where workspace_id = $1 and status = 'open' order by starts_at limit 20",
    [ws],
  );
  const u = await db.query<{ id: string; invitee_email: string | null; ms: number }>(
    "select id, invitee_email, (extract(epoch from starts_at) * 1000)::bigint as ms from meetings where workspace_id = $1 and account_id is null and status <> 'cancelled' order by starts_at limit 20",
    [ws],
  );
  const accounts = u.rows.length
    ? (await db.query<{ id: string; name: string; domain_norm: string }>("select id, name, domain_norm from accounts where workspace_id = $1 order by lower(name) limit 500", [ws])).rows.map((a) => ({
        id: a.id,
        name: a.name,
        domain: a.domain_norm,
      }))
    : [];
  const when = (ms: number) => meetingTimes({ startsAtMs: Number(ms), attendeeZone: null, founderZone }).founder;
  return {
    suggestions: s.rows.map((r) => ({ id: r.id, text: r.text, when: when(r.ms) })),
    unmatched: u.rows.map((r) => ({ id: r.id, invitee: r.invitee_email, when: when(r.ms) })),
    accounts,
  };
}

export interface BookingSettingsView {
  url: string | null;
  tool: string | null;
  health: CaptureHealth;
  lastRecognised: string | null;
  testStartedAtMs: number | null;
  gmailConnected: boolean;
}

export async function loadBookingSettings(db: Db, ws: string, nowMs: number, founderZone: string): Promise<BookingSettingsView> {
  const { url, tool } = await bookingUrlOf(db, ws);
  const used = await db.query<{ n: number }>("select count(*)::int as n from sends where workspace_id = $1", [ws]);
  const health = await bookingCaptureHealth(db, ws, { nowMs, linkInUse: !!url && Number(used.rows[0].n) > 0 });
  const t = await db.query<{ ms: number | null }>("select (extract(epoch from booking_test_started_at) * 1000)::bigint as ms from workspaces where id = $1", [ws]);
  const g = await db.query<{ n: number }>("select count(*)::int as n from mailboxes where workspace_id = $1", [ws]);
  return {
    url,
    tool,
    health,
    lastRecognised: health.lastRecognisedAtMs === null ? null : meetingTimes({ startsAtMs: health.lastRecognisedAtMs, attendeeZone: null, founderZone }).founder,
    testStartedAtMs: t.rows[0]?.ms === null || t.rows[0]?.ms === undefined ? null : Number(t.rows[0].ms),
    gmailConnected: Number(g.rows[0].n) > 0,
  };
}

export interface AccountMeetingLine {
  id: string;
  founderTime: string;
  attendeeTime: string | null;
  status: string;
}

export async function loadAccountMeetings(db: Db, ws: string, accountId: string, founderZone: string): Promise<AccountMeetingLine[]> {
  const r = await db.query<{ id: string; ms: number; attendee_tz: string | null; status: string }>(
    "select id, (extract(epoch from starts_at) * 1000)::bigint as ms, attendee_tz, status from meetings where workspace_id = $1 and account_id = $2 and status <> 'cancelled' order by starts_at",
    [ws, accountId],
  );
  return r.rows.map((m) => {
    const t = meetingTimes({ startsAtMs: Number(m.ms), attendeeZone: m.attendee_tz, founderZone });
    return { id: m.id, founderTime: t.founder, attendeeTime: t.attendee, status: m.status };
  });
}
