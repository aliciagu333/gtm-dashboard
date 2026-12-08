/**
 * Contract CT-W/meetings-read, real (BP-16, D203): the meetings captured from booking emails,
 * the "Booked" button and accepted invitations. Times are UTC ISO instants plus the attendee's
 * zone (JOB-24); `between` is half-open [from, to) and sorted by start (DB-63).
 */
import type { PgClient } from "@/lib/db/client";
import type { MeetingView, MeetingsReader } from "@/lib/contracts/meetings";
import type { MeetingStatus } from "@/lib/contracts/enums";

interface Row {
  id: string;
  account_id: string | null;
  people: string[] | null;
  person_id: string | null;
  starts_ms: number;
  attendee_tz: string | null;
  status: MeetingStatus;
  booking_source: string;
}

const SELECT = `select id, account_id, people, person_id, (extract(epoch from starts_at) * 1000)::bigint as starts_ms, attendee_tz, status, booking_source from meetings`;

function view(r: Row): MeetingView {
  const people = r.people && r.people.length ? r.people : r.person_id ? [r.person_id] : [];
  return {
    meetingId: r.id,
    accountId: r.account_id,
    personIds: [...people],
    startsAt: isoUtc(Number(r.starts_ms)),
    zone: r.attendee_tz ?? "UTC",
    status: r.status,
    source: r.booking_source === "manual" ? "founder" : "booking_email",
  };
}

function isoUtc(ms: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  const frac = String(((ms % 1000) + 1000) % 1000).padStart(3, "0");
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${frac}Z`;
}

export function createMeetingsReader(db: Pick<PgClient, "query">): MeetingsReader {
  return {
    async between(ws, fromIso, toIso) {
      const r = await db.query<Row>(`${SELECT} where workspace_id = $1 and starts_at >= $2::timestamptz and starts_at < $3::timestamptz order by starts_at, id`, [ws, fromIso, toIso]);
      return r.rows.map(view);
    },
    async forAccount(ws, accountId) {
      const r = await db.query<Row>(`${SELECT} where workspace_id = $1 and account_id = $2 order by starts_at, id`, [ws, accountId]);
      return r.rows.map(view);
    },
  };
}
