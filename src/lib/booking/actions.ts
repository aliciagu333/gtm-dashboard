/**
 * Booking actions (BP-16): the booking link and its per-prospect tracking parameter (F-S5-04),
 * the "Booked" button, invitation suggestions, unmatched meetings, the setup test booking and
 * capture health. Every change goes through the one action wrapper (BR-3) as the Owner (D118);
 * none of them sends anything to a prospect.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { toolForLinkHost } from "./tools";
import { localInputToUtc, isValidZone, meetingTimes } from "./time";
import { TEST_WINDOW_MS } from "./capture";

export const LINK_SAVED = "Saved — open it once to check it works";
export const HEALTH_WARNING = "Check that your booking tool emails you about new bookings";
export const SILENCE_MS = 14 * 24 * 60 * 60_000;

/** How to turn on the booking tool's own notification emails (JOB-26). */
export const BOOKING_FIX_STEPS: Readonly<Record<"calendly" | "cal_com" | "other", readonly string[]>> = {
  calendly: [
    "In Calendly, open Availability, then Notifications (or your event type's Notifications and Cancellation policy).",
    "Turn on the email notifications to you for new events, cancellations and reschedules.",
    "Check the email they go to is the Gmail you connected here.",
    "Make a test booking again.",
  ],
  cal_com: [
    "In Cal.com, open Settings, then Notifications (or your event type's Advanced tab).",
    "Make sure host emails for new, cancelled and rescheduled bookings are on.",
    "Check the email they go to is the Gmail you connected here.",
    "Make a test booking again.",
  ],
  other: [
    "Turn on your booking tool's email to you for each new, cancelled or moved booking.",
    "Send those emails to the Gmail you connected here.",
    "Until then, press \"Booked\" on an account when a meeting is agreed.",
  ],
};

function newId(): string {
  return crypto.randomUUID();
}

export function checkBookingUrl(raw: unknown): { ok: true; url: string; tool: "calendly" | "cal_com" | "other" } | { ok: false; message: string } {
  const s = typeof raw === "string" ? raw.trim() : "";
  const bad = { ok: false as const, message: "That isn't a web address. Paste the link people use to book you, starting with https://" };
  if (!s || s.length > 500 || /\s/.test(s)) return bad;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return bad;
  }
  if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password) return bad;
  return { ok: true, url: u.toString(), tool: toolForLinkHost(u.hostname) };
}

/** BOOK.link.save: the founder's Cal.com or Calendly link (Tier 2, D511). */
export async function saveBookingLink(db: Db, ctx: ActionContext, input: { url: string; idempotencyId?: string }): Promise<ActionResult<{ message: string; url: string }>> {
  const chk = checkBookingUrl(input.url);
  return runAction(db, ctx, {
    name: "booking.link.save",
    idempotencyId: input.idempotencyId ?? `booking.link:${newId()}`,
    input,
    validate: () => (chk.ok ? true : chk.message),
    run: async (tx) => {
      if (!chk.ok) throw new Error("unreachable");
      await tx.query("update workspaces set booking_url = $2, booking_tool = $3 where id = $1", [ctx.ws, chk.url, chk.tool]);
      return { message: LINK_SAVED, url: chk.url };
    },
  });
}

export async function bookingUrlOf(db: Db, ws: string): Promise<{ url: string | null; tool: string | null }> {
  const r = await db.query<{ booking_url: string | null; booking_tool: string | null }>("select booking_url, booking_tool from workspaces where id = $1", [ws]);
  return { url: r.rows[0]?.booking_url ?? null, tool: r.rows[0]?.booking_tool ?? null };
}

function randomRef(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => (b % 36).toString(36)).join("") + [...bytes.slice(0, 4)].map((b) => (b % 36).toString(36)).join("");
}

/**
 * The founder's booking link with this prospect's own tracking parameter (F-S5-04). The
 * parameter is a random reference stored on the person: it never carries the person id or email.
 */
export async function bookingLinkFor(db: Db, o: { ws: string; personId: string }): Promise<string> {
  const { url } = await bookingUrlOf(db, o.ws);
  if (!url) throw new Error("no booking link saved");
  let ref = (await db.query<{ booking_ref: string | null }>("select booking_ref from people where id = $1 and workspace_id = $2", [o.personId, o.ws])).rows[0]?.booking_ref ?? null;
  if (!ref) {
    const candidate = randomRef();
    await db.writeOnce(`booking.ref:${o.personId}`, async (tx) => {
      await tx.query("update people set booking_ref = $3 where id = $1 and workspace_id = $2 and booking_ref is null", [o.personId, o.ws, candidate]);
    });
    ref = (await db.query<{ booking_ref: string | null }>("select booking_ref from people where id = $1", [o.personId])).rows[0]?.booking_ref ?? candidate;
  }
  const u = new URL(url);
  u.searchParams.set("utm_source", "gtm");
  u.searchParams.set("utm_content", ref);
  return u.toString();
}

/** The line BP-15's meeting-request reply draft uses; null when no link is saved. */
export async function meetingRequestLine(db: Db, o: { ws: string; personId: string }): Promise<string | null> {
  const { url } = await bookingUrlOf(db, o.ws);
  if (!url) return null;
  return `Pick a time that suits you here: ${await bookingLinkFor(db, o)}`;
}

/** BOOK.booked: a meeting agreed outside the booking tool. A past date is refused. */
export async function markBooked(
  db: Db,
  ctx: ActionContext,
  input: { accountId: string; personId?: string | null; local: string; zone: string; nowMs: number; idempotencyId?: string },
): Promise<ActionResult<{ meetingId: string }>> {
  const startsAtMs = localInputToUtc(input.local, input.zone);
  return runAction(db, ctx, {
    name: "booking.booked",
    idempotencyId: input.idempotencyId ?? `booking.booked:${newId()}`,
    input,
    subject: input.accountId,
    validate: () => {
      if (!isValidZone(input.zone)) return "Pick a time zone.";
      if (startsAtMs === null) return "Pick a date and a time.";
      if (startsAtMs <= input.nowMs) return "That time has already passed. Pick a future date and time.";
      return true;
    },
    run: async (tx) => {
      const acc = await tx.query<{ id: string }>("select id from accounts where id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
      if (!acc.rows[0]) throw new Error("account not in this workspace");
      const person =
        input.personId ??
        (await tx.query<{ id: string }>("select id from people where account_id = $1 order by created_at limit 1", [input.accountId])).rows[0]?.id ??
        null;
      const r = await tx.query<{ id: string }>(
        `insert into meetings (workspace_id, account_id, person_id, people, starts_at, attendee_tz, booking_source, external_id, status, first_seen_at)
         values ($1, $2, $3, $4::uuid[], to_timestamp($5::double precision / 1000), $6, 'manual', $7, 'booked', to_timestamp($8::double precision / 1000))
         returning id`,
        [ctx.ws, input.accountId, person, person ? [person] : [], startsAtMs, input.zone, `manual:${newId()}`, input.nowMs],
      );
      return { meetingId: r.rows[0].id };
    },
  });
}

/** BOOK.suggest.accept: "Add it" makes the meeting (and stops the sequence); "Not a meeting" dismisses. */
export async function acceptSuggestion(db: Db, ctx: ActionContext, input: { suggestionId: string; accept: boolean; idempotencyId?: string }): Promise<ActionResult<{ meetingId: string | null }>> {
  return runAction(db, ctx, {
    name: input.accept ? "booking.suggestion.accept" : "booking.suggestion.dismiss",
    idempotencyId: input.idempotencyId ?? `booking.suggestion:${input.suggestionId}`,
    input,
    subject: input.suggestionId,
    run: async (tx) => {
      const s = (
        await tx.query<{ id: string; account_id: string; person_id: string | null; external_id: string; starts_ms: number; ends_ms: number | null; attendee_tz: string | null; status: string }>(
          `select id, account_id, person_id, external_id, (extract(epoch from starts_at) * 1000)::bigint as starts_ms,
                  (extract(epoch from ends_at) * 1000)::bigint as ends_ms, attendee_tz, status
             from meeting_suggestions where id = $1 and workspace_id = $2`,
          [input.suggestionId, ctx.ws],
        )
      ).rows[0];
      if (!s || s.status !== "open") return { meetingId: null };
      if (!input.accept) {
        await tx.query("update meeting_suggestions set status = 'dismissed' where id = $1", [s.id]);
        return { meetingId: null };
      }
      const m = await tx.query<{ id: string }>(
        `insert into meetings (workspace_id, account_id, person_id, people, starts_at, ends_at, attendee_tz, booking_source, external_id, status)
         values ($1, $2, $3, $4::uuid[], to_timestamp($5::double precision / 1000), to_timestamp($6::double precision / 1000), $7, 'invitation', $8, 'booked')
         on conflict (workspace_id, external_id) do update set account_id = coalesce(meetings.account_id, excluded.account_id)
         returning id`,
        [ctx.ws, s.account_id, s.person_id, s.person_id ? [s.person_id] : [], Number(s.starts_ms), s.ends_ms === null ? null : Number(s.ends_ms), s.attendee_tz, s.external_id],
      );
      await tx.query("update meeting_suggestions set status = 'accepted', meeting_id = $2 where id = $1", [s.id, m.rows[0].id]);
      return { meetingId: m.rows[0].id };
    },
  });
}

/** BOOK.unmatched.link: link a meeting no prospect matched to an account; its sequence stops. */
export async function linkUnmatched(db: Db, ctx: ActionContext, input: { meetingId: string; accountId: string; personId?: string | null; idempotencyId?: string }): Promise<ActionResult<{ meetingId: string }>> {
  return runAction(db, ctx, {
    name: "booking.unmatched.link",
    idempotencyId: input.idempotencyId ?? `booking.link-meeting:${input.meetingId}:${input.accountId}`,
    input,
    subject: input.meetingId,
    run: async (tx) => {
      const acc = await tx.query<{ id: string }>("select id from accounts where id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
      if (!acc.rows[0]) throw new Error("account not in this workspace");
      const u = await tx.query<{ id: string }>(
        "update meetings set account_id = $3, person_id = coalesce($4, person_id), people = case when $4::uuid is null then people else array[$4::uuid] end where id = $1 and workspace_id = $2 and account_id is null returning id",
        [input.meetingId, ctx.ws, input.accountId, input.personId ?? null],
      );
      if (!u.rows[0]) throw new Error("meeting already linked");
      return { meetingId: u.rows[0].id };
    },
  });
}

/** BOOK.capture.test: start the 10-minute wait for the founder's own test booking. */
export async function startBookingTest(db: Db, ctx: ActionContext, input: { nowMs: number; idempotencyId?: string }): Promise<ActionResult<{ startedAtMs: number }>> {
  return runAction(db, ctx, {
    name: "booking.test.start",
    idempotencyId: input.idempotencyId ?? `booking.test:${newId()}`,
    input,
    run: async (tx) => {
      await tx.query("update workspaces set booking_test_started_at = to_timestamp($2::double precision / 1000) where id = $1", [ctx.ws, input.nowMs]);
      return { startedAtMs: input.nowMs };
    },
  });
}

export interface TestBookingStatus {
  state: "waiting" | "recognised" | "timed_out";
  tracker: "grey" | "green" | "amber";
  message: string;
  fixSteps: typeof BOOKING_FIX_STEPS | null;
  offerBookedButton: boolean;
}

export async function testBookingStatus(db: Db, ws: string, o: { startedAtMs: number; nowMs: number; founderZone?: string }): Promise<TestBookingStatus> {
  const r = await db.query<{ parsed: { startsAtMs?: number } }>(
    "select parsed from booking_emails where workspace_id = $1 and is_test and received_at >= to_timestamp($2::double precision / 1000) order by received_at limit 1",
    [ws, o.startedAtMs],
  );
  if (r.rows[0]) {
    const at = Number(r.rows[0].parsed?.startsAtMs);
    const when = Number.isFinite(at) ? ` — test booking for ${meetingTimes({ startsAtMs: at, attendeeZone: null, founderZone: o.founderZone ?? "UTC" }).founder}` : "";
    return { state: "recognised", tracker: "green", message: `Booking emails recognised${when}`, fixSteps: null, offerBookedButton: false };
  }
  if (o.nowMs - o.startedAtMs >= TEST_WINDOW_MS) {
    return {
      state: "timed_out",
      tracker: "amber",
      message: "No booking email arrived in 10 minutes. Turn on your booking tool's emails to you, or press \"Booked\" when a meeting is agreed.",
      fixSteps: BOOKING_FIX_STEPS,
      offerBookedButton: true,
    };
  }
  return { state: "waiting", tracker: "grey", message: "Waiting for the booking email (up to 10 minutes)…", fixSteps: null, offerBookedButton: false };
}

export interface CaptureHealth {
  lastRecognisedAtMs: number | null;
  warning: string | null;
  unknownFormats: number;
}

/** "Last booking email recognised" plus the 14-day silence warning and unread layouts (JOB-29). */
export async function bookingCaptureHealth(db: Db, ws: string, o: { nowMs: number; linkInUse: boolean }): Promise<CaptureHealth> {
  const r = await db.query<{ last: number | null; unknown: number }>(
    `select (select (extract(epoch from max(received_at)) * 1000)::bigint from booking_emails where workspace_id = $1 and parse_status = 'ok') as last,
            (select count(*)::int from booking_emails where workspace_id = $1 and parse_status = 'unknown_format') as unknown`,
    [ws],
  );
  const last = r.rows[0]?.last === null || r.rows[0]?.last === undefined ? null : Number(r.rows[0].last);
  const silent = last === null || o.nowMs - last > SILENCE_MS;
  return { lastRecognisedAtMs: last, warning: o.linkInUse && silent ? HEALTH_WARNING : null, unknownFormats: Number(r.rows[0]?.unknown ?? 0) };
}
