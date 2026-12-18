/**
 * Prep timing (F-S6-03): the day before, a meeting goes into the founder's digest; 2 hours before,
 * an alert. Both go through BP-09's founder notifier (notify-founder: in app, browser and, while
 * the app is open, email to the founder's own address only, D116/D118). The notifier has no
 * recipient field, so nothing here can address a person in `people`.
 *
 * This runs whenever the app is open (Today and Meetings tick). If the app was closed at the alert
 * time, the alert shows at the next open as long as the meeting has not started; after the start
 * it is dropped. While the app is closed the booking tool's own reminders cover it, which the
 * Meetings page says. Each notice is sent once (meetings.prep_digest_at / prep_alert_at); when the
 * notifier is not built yet, nothing is marked and the Meetings page still shows the alert itself.
 */
import type { Db } from "../db/open";
import { provider, NotBuiltError } from "../contracts/providers";
import { meetingTimes } from "../booking/time";

export const HOUR_MS = 3_600_000;
export const ALERT_BEFORE_MS = 2 * HOUR_MS;
/** "The day before": the digest picks up meetings starting within the next 30 hours. */
export const DIGEST_WINDOW_MS = 30 * HOUR_MS;

export interface UpcomingMeeting {
  meetingId: string;
  accountId: string | null;
  company: string;
  startsAtMs: number;
  when: string;
}

async function upcoming(db: Db, ws: string, nowMs: number, windowMs: number): Promise<Array<UpcomingMeeting & { digestAt: string | null; alertAt: string | null }>> {
  const r = await db.query<{ id: string; account_id: string | null; company: string | null; invitee_email: string | null; starts_ms: number; attendee_tz: string | null; prep_digest_at: string | null; prep_alert_at: string | null }>(
    `select m.id, m.account_id, a.name as company, m.invitee_email, (extract(epoch from m.starts_at) * 1000)::bigint as starts_ms, m.attendee_tz,
            m.prep_digest_at::text, m.prep_alert_at::text
       from meetings m left join accounts a on a.id = m.account_id
      where m.workspace_id = $1 and m.status in ('booked','rescheduled')
        and m.starts_at > to_timestamp($2::double precision / 1000) and m.starts_at <= to_timestamp($3::double precision / 1000)
      order by m.starts_at`,
    [ws, nowMs, nowMs + windowMs],
  );
  return r.rows.map((m) => ({
    meetingId: m.id,
    accountId: m.account_id,
    company: m.company ?? m.invitee_email ?? "A meeting",
    startsAtMs: Number(m.starts_ms),
    when: "",
    digestAt: m.prep_digest_at,
    alertAt: m.prep_alert_at,
  }));
}

/** Meetings starting within 2 hours: the Meetings page shows these as in-app alerts. */
export async function dueAlerts(db: Db, ws: string, nowMs: number, zone: string): Promise<UpcomingMeeting[]> {
  return (await upcoming(db, ws, nowMs, ALERT_BEFORE_MS)).map(({ digestAt: _d, alertAt: _a, ...m }) => ({ ...m, when: meetingTimes({ startsAtMs: m.startsAtMs, attendeeZone: null, founderZone: zone }).founder }));
}

/** Meetings starting within the next 24 hours, soonest first: Today's "Next 24 hours" cell (SCREENS_SPEC §1, D253). */
export async function nextDayMeetings(db: Db, ws: string, nowMs: number, zone: string): Promise<UpcomingMeeting[]> {
  return (await upcoming(db, ws, nowMs, 24 * HOUR_MS)).map(({ digestAt: _d, alertAt: _a, ...m }) => ({ ...m, when: meetingTimes({ startsAtMs: m.startsAtMs, attendeeZone: null, founderZone: zone }).founder }));
}

async function tryNotify(ws: string, n: Parameters<ReturnType<typeof provider<"notify-founder">>["notify"]>[1]): Promise<boolean> {
  try {
    await provider("notify-founder").notify(ws, n);
    return true;
  } catch (err) {
    if (err instanceof NotBuiltError) return false;
    throw err;
  }
}

/** One pass: the day-before digest entry and the 2-hours-before alert, each at most once. */
export async function runPrepNotifications(db: Db, o: { ws: string; nowMs: number; zone: string }): Promise<{ digest: string[]; alerts: string[] }> {
  const out = { digest: [] as string[], alerts: [] as string[] };
  for (const m of await upcoming(db, o.ws, o.nowMs, DIGEST_WINDOW_MS)) {
    const when = meetingTimes({ startsAtMs: m.startsAtMs, attendeeZone: null, founderZone: o.zone }).founder;
    const link = `/meetings?id=${m.meetingId}`;
    const soon = m.startsAtMs - o.nowMs <= ALERT_BEFORE_MS;
    if (soon && !m.alertAt) {
      if (await tryNotify(o.ws, { kind: "meeting_prep", title: `${m.company} at ${when}: open your prep`, link, safety: false })) {
        await db.writeOnce(`meeting.prep.alert:${m.meetingId}`, (tx) => tx.query("update meetings set prep_alert_at = to_timestamp($2::double precision / 1000) where id = $1", [m.meetingId, o.nowMs]));
        out.alerts.push(m.meetingId);
      }
    } else if (!soon && !m.digestAt) {
      if (await tryNotify(o.ws, { kind: "digest", title: `Tomorrow: ${m.company} at ${when}`, body: "Your prep kit is ready on the Meetings page.", link, safety: false })) {
        await db.writeOnce(`meeting.prep.digest:${m.meetingId}`, (tx) => tx.query("update meetings set prep_digest_at = to_timestamp($2::double precision / 1000) where id = $1", [m.meetingId, o.nowMs]));
        out.digest.push(m.meetingId);
      }
    }
  }
  return out;
}
