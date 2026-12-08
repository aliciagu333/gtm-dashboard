// BP-16 test helpers: booking-tool notification emails as the BP-03e Gmail adapter hands them over
// (headers, text body, and the text/calendar attachment), built from each tool's sender and DKIM
// domains as the builder records them in BOOKING_TOOLS (D510: from the tools' published formats
// until Alicia's real samples are swapped in). Nothing here is a real person or a real email.
import { BOOKING_TOOLS, type BookingToolId } from "../../src/lib/booking/tools";

export interface BookingMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDateMs: number;
  headers: Record<string, string>;
  snippet: string;
  bodyText?: string;
  attachments?: Array<{ mimeType: string; filename?: string; data: string }>;
}

// Fixed instants are formatted with Intl (no Date construction: the clock rule, CC-25).
const UTC = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function utcParts(ms: number) {
  const p = Object.fromEntries(UTC.formatToParts(ms).map((x) => [x.type, x.value]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}
/** iCalendar UTC form, e.g. 20261214T180000Z. */
export function icsUtc(ms: number): string {
  const t = utcParts(ms);
  return `${t.y}${t.mo}${t.d}T${t.h}${t.mi}${t.s}Z`;
}
/** ISO 8601 UTC, e.g. 2026-12-14T18:00:00Z. */
export function isoUtc(ms: number): string {
  const t = utcParts(ms);
  return `${t.y}-${t.mo}-${t.d}T${t.h}:${t.mi}:${t.s}Z`;
}

export function ics(o: {
  method: "REQUEST" | "CANCEL";
  uid: string;
  startMs?: number;
  endMs?: number;
  /** Local wall time with TZID instead of UTC, e.g. { tzid: "Europe/London", local: "20270329T100000" }. */
  local?: { tzid: string; start: string; end: string };
  invitee: string;
  host: string;
  sequence?: number;
  summary?: string;
}): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Example Booking Tool//EN",
    `METHOD:${o.method}`,
    "BEGIN:VEVENT",
    `UID:${o.uid}`,
    `SEQUENCE:${o.sequence ?? 0}`,
    o.local ? `DTSTART;TZID=${o.local.tzid}:${o.local.start}` : `DTSTART:${icsUtc(o.startMs!)}`,
    o.local ? `DTEND;TZID=${o.local.tzid}:${o.local.end}` : `DTEND:${icsUtc(o.endMs ?? o.startMs! + 30 * 60_000)}`,
    `SUMMARY:${o.summary ?? "30 minute chat"}`,
    `ORGANIZER;CN=Avery Founder:mailto:${o.host}`,
    `ATTENDEE;CN=Invitee;ROLE=REQ-PARTICIPANT:mailto:${o.invitee}`,
    o.method === "CANCEL" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export type Dkim = "pass" | "fail" | "none" | "pass_other_domain";

let msgSeq = 0;
/**
 * A booking-tool notification email to the founder. `dkim` controls Gmail's own
 * Authentication-Results line (JOB-23); `fromDomain` overrides the sender (look-alike tests).
 */
export function bookingEmail(o: {
  tool: BookingToolId;
  kind: "new" | "cancelled" | "rescheduled";
  uid: string;
  startMs: number;
  invitee: string;
  host?: string;
  dkim?: Dkim;
  fromDomain?: string;
  receivedMs: number;
  local?: { tzid: string; start: string; end: string };
  id?: string;
  withIcs?: boolean;
  bodyText?: string;
  label?: "INBOX" | "SPAM";
}): BookingMessage {
  const tool = BOOKING_TOOLS[o.tool];
  const domain = o.fromDomain ?? tool.senderDomains[0];
  const dkimDomain = o.dkim === "pass_other_domain" ? "mailer.example.net" : tool.dkimDomains[0];
  const dkim = o.dkim ?? "pass";
  const host = o.host ?? "founder@lane.example.com";
  const subject = { new: "New Event: 30 minute chat", cancelled: "Canceled: 30 minute chat", rescheduled: "Updated: 30 minute chat" }[o.kind];
  const headers: Record<string, string> = {
    from: `Booking Tool <notifications@${domain}>`,
    to: host,
    subject,
    "message-id": `<${o.id ?? `bk-${++msgSeq}`}@${domain}>`,
    date: isoUtc(o.receivedMs),
  };
  if (dkim !== "none") {
    headers["authentication-results"] = `mx.google.com; dkim=${dkim === "fail" ? "fail" : "pass"} header.i=@${dkimDomain} header.s=s1; spf=pass smtp.mailfrom=${domain}; dmarc=pass header.from=${domain}`;
  }
  const method = o.kind === "cancelled" ? "CANCEL" : "REQUEST";
  const withIcs = o.withIcs ?? true;
  return {
    id: o.id ?? `bk-${++msgSeq}`,
    threadId: `t-${o.uid}`,
    labelIds: [o.label ?? "INBOX"],
    internalDateMs: o.receivedMs,
    headers,
    snippet: subject,
    bodyText:
      o.bodyText ??
      `${subject}\n\nInvitee: ${o.invitee}\nEvent date/time: ${isoUtc(o.startMs)}\nInvitee time zone: Europe/London\n`,
    attachments: withIcs
      ? [{ mimeType: "text/calendar", filename: "invite.ics", data: ics({ method, uid: o.uid, startMs: o.startMs, local: o.local, invitee: o.invitee, host, sequence: o.kind === "rescheduled" ? 1 : 0 }) }]
      : [],
  };
}

/** A calendar invitation from some other calendar (not a booking tool) — only ever a suggestion. */
export function otherInvite(o: { uid: string; startMs: number; invitee: string; receivedMs: number; fromDomain?: string }): BookingMessage {
  const domain = o.fromDomain ?? "calendar.example.org";
  return {
    id: `inv-${++msgSeq}`,
    threadId: `ti-${o.uid}`,
    labelIds: ["INBOX"],
    internalDateMs: o.receivedMs,
    headers: {
      from: `${o.invitee}`,
      to: "founder@lane.example.com",
      subject: "Invitation: Intro call",
      "authentication-results": `mx.google.com; dkim=pass header.i=@${domain}`,
    },
    snippet: "Invitation: Intro call",
    bodyText: "You have been invited to Intro call.",
    attachments: [{ mimeType: "text/calendar", filename: "invite.ics", data: ics({ method: "REQUEST", uid: o.uid, startMs: o.startMs, invitee: o.invitee, host: "founder@lane.example.com" }) }],
  };
}

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
