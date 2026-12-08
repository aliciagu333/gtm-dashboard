/**
 * Booking-email parsing (F-S5-10, JOB-23, JOB-29). Code only, no AI: the text is untrusted and
 * never reaches a model. Order: is it booking-shaped at all; does it come from a booking tool's
 * own domain with a DKIM pass in Gmail's Authentication-Results (anything else is refused);
 * then the attached .ics first (UID, start, end, zone, attendees, METHOD) and the email text
 * second. A layout we cannot read is "unknown_format", never a guessed meeting.
 */
import { BOOKING_TOOLS, hostIsOrUnder, toolForSenderDomain, type BookingToolId } from "./tools";
import { isValidZone, zonedWallToUtc } from "./time";

export interface BookingAttachment {
  mimeType: string;
  filename?: string;
  data: string;
}

/** BP-03e's GmailMessage plus its text/calendar parts (D512). */
export interface BookingMessageInput {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDateMs: number;
  headers: Record<string, string>;
  snippet: string;
  bodyText?: string;
  attachments?: BookingAttachment[];
}

export type BookingKind = "new" | "cancelled" | "rescheduled";

export interface ParsedBooking {
  status: "ok";
  tool: BookingToolId;
  kind: BookingKind;
  uid: string;
  startsAtMs: number;
  endsAtMs: number | null;
  zone: string | null;
  attendees: string[];
  invitee: string | null;
  organizer: string | null;
  source: "ics" | "text";
}

export type ParseResult =
  | ParsedBooking
  | { status: "rejected"; tool: BookingToolId | "unknown"; reason: "lookalike_sender" | "no_dkim_pass" }
  | { status: "unknown_format"; tool: BookingToolId }
  | { status: "not_booking" };

const BOOKING_SUBJECT = /^\s*(new event|new booking|canceled|cancelled|updated|rescheduled|booking (confirmed|cancelled|canceled|rescheduled)|event (canceled|cancelled|rescheduled))\b/i;

export function addressFrom(value: string | undefined): string {
  const v = (value ?? "").trim();
  const m = /<([^>]+)>/.exec(v);
  return (m ? m[1] : v).trim().toLowerCase();
}

export function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at < 0 ? "" : address.slice(at + 1).toLowerCase();
}

/** Domains with a DKIM pass in Gmail's own Authentication-Results header (only that header). */
export function dkimPassDomains(headers: Record<string, string>): string[] {
  const ar = headers["authentication-results"];
  if (!ar) return [];
  const out: string[] = [];
  for (const clause of ar.split(";")) {
    const c = clause.trim();
    if (!/^dkim=pass\b/i.test(c)) continue;
    const i = /header\.i=@?([^\s;]+)/i.exec(c);
    const d = /header\.d=([^\s;]+)/i.exec(c);
    const dom = (i?.[1] ?? d?.[1] ?? "").replace(/^.*@/, "").toLowerCase();
    if (dom) out.push(dom);
  }
  return out;
}

// ---------- iCalendar ----------

export interface IcsEvent {
  method: string | null;
  uid: string | null;
  sequence: number;
  status: string | null;
  start: { value: string; tzid: string | null } | null;
  end: { value: string; tzid: string | null } | null;
  attendees: string[];
  organizer: string | null;
  summary: string | null;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

export function parseIcs(text: string): IcsEvent | null {
  const lines = unfold(text);
  let method: string | null = null;
  let inEvent = false;
  let ev: IcsEvent | null = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1).trim();
    const [nameRaw, ...params] = head.split(";");
    const name = nameRaw.toUpperCase();
    if (name === "METHOD" && !inEvent) method = value.toUpperCase();
    if (name === "BEGIN" && value.toUpperCase() === "VEVENT") {
      if (ev) break; // the first event only
      inEvent = true;
      ev = { method, uid: null, sequence: 0, status: null, start: null, end: null, attendees: [], organizer: null, summary: null };
      continue;
    }
    if (name === "END" && value.toUpperCase() === "VEVENT") {
      inEvent = false;
      continue;
    }
    if (!inEvent || !ev) continue;
    const tzid = params.map((p) => /^TZID=(.+)$/i.exec(p)?.[1] ?? null).find((x) => x) ?? null;
    switch (name) {
      case "UID":
        ev.uid = value || null;
        break;
      case "SEQUENCE":
        ev.sequence = Number.isFinite(Number(value)) ? Number(value) : 0;
        break;
      case "STATUS":
        ev.status = value.toUpperCase();
        break;
      case "DTSTART":
        ev.start = { value, tzid: tzid ? tzid.replace(/^"|"$/g, "") : null };
        break;
      case "DTEND":
        ev.end = { value, tzid: tzid ? tzid.replace(/^"|"$/g, "") : null };
        break;
      case "SUMMARY":
        ev.summary = value;
        break;
      case "ATTENDEE": {
        const m = /mailto:(.+)$/i.exec(value);
        if (m) ev.attendees.push(m[1].trim().toLowerCase());
        break;
      }
      case "ORGANIZER": {
        const m = /mailto:(.+)$/i.exec(value);
        if (m) ev.organizer = m[1].trim().toLowerCase();
        break;
      }
      default:
        break; // unknown fields are ignored (JOB-29)
    }
  }
  if (ev && ev.method === null) ev.method = method;
  return ev;
}

/** An iCalendar date-time to UTC ms: "…Z" is UTC, TZID is wall time in that zone. */
export function icsInstant(v: { value: string; tzid: string | null }): { ms: number; zone: string | null } | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v.value);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (m[7] === "Z") return { ms: Date.UTC(y, mo - 1, d, h, mi, s), zone: v.tzid && isValidZone(v.tzid) ? v.tzid : null };
  if (v.tzid && isValidZone(v.tzid)) return { ms: zonedWallToUtc(y, mo, d, h, mi, s, v.tzid), zone: v.tzid };
  return null; // floating time: we cannot know the instant
}

export function calendarPart(msg: BookingMessageInput): string | null {
  for (const a of msg.attachments ?? []) if (/^text\/calendar\b/i.test(a.mimeType) || /\.ics$/i.test(a.filename ?? "")) return a.data;
  return null;
}

function kindFromSubject(subject: string): BookingKind {
  if (/^\s*(canceled|cancelled|booking (cancelled|canceled)|event (canceled|cancelled))\b/i.test(subject)) return "cancelled";
  if (/^\s*(updated|rescheduled|booking rescheduled|event rescheduled)\b/i.test(subject)) return "rescheduled";
  return "new";
}

function pickInvitee(attendees: string[], organizer: string | null, founder: string | null): string | null {
  return attendees.find((a) => a !== organizer && a !== founder) ?? null;
}

function fromIcs(tool: BookingToolId, ics: IcsEvent, subject: string, founder: string | null): ParsedBooking | null {
  if (!ics.uid || !ics.start) return null;
  const start = icsInstant(ics.start);
  if (!start) return null;
  const end = ics.end ? icsInstant(ics.end) : null;
  const cancelled = ics.method === "CANCEL" || ics.status === "CANCELLED";
  const subjectKind = kindFromSubject(subject);
  const kind: BookingKind = cancelled ? "cancelled" : subjectKind === "rescheduled" || ics.sequence > 0 ? "rescheduled" : "new";
  return {
    status: "ok",
    tool,
    kind,
    uid: ics.uid,
    startsAtMs: start.ms,
    endsAtMs: end && end.ms > start.ms ? end.ms : null,
    zone: start.zone,
    attendees: ics.attendees,
    invitee: pickInvitee(ics.attendees, ics.organizer, founder),
    organizer: ics.organizer,
    source: "ics",
  };
}

const TEXT_INVITEE = /^\s*(?:invitee(?: email)?|attendee|booked by|email)\s*:\s*([^\s@]+@[^\s@]+\.[^\s@]+)\s*$/im;
const TEXT_WHEN = /^\s*(?:event date\/time|date\/time|when|start(?: time)?)\s*:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z)\s*$/im;
const TEXT_ZONE = /^\s*(?:invitee )?time ?zone\s*:\s*([A-Za-z_]+\/[A-Za-z_/+-]+)\s*$/im;
const TEXT_ID = /^\s*(?:event uuid|booking (?:id|uid)|uid)\s*:\s*([A-Za-z0-9._@-]{4,200})\s*$/im;

function fromText(tool: BookingToolId, body: string, subject: string): ParsedBooking | null {
  const inv = TEXT_INVITEE.exec(body);
  const when = TEXT_WHEN.exec(body);
  if (!inv || !when) return null;
  const startsAtMs = Date.parse(when[1]);
  if (!Number.isFinite(startsAtMs)) return null;
  const zoneRaw = TEXT_ZONE.exec(body)?.[1] ?? null;
  const invitee = inv[1].toLowerCase();
  const explicitId = TEXT_ID.exec(body)?.[1] ?? null;
  return {
    status: "ok",
    tool,
    kind: kindFromSubject(subject),
    uid: explicitId ?? `${tool}:${invitee}:${when[1]}`,
    startsAtMs,
    endsAtMs: null,
    zone: zoneRaw && isValidZone(zoneRaw) ? zoneRaw : null,
    attendees: [invitee],
    invitee,
    organizer: null,
    source: "text",
  };
}

/** Is this email a booking-tool notification at all (genuine or forged)? */
export function bookingShaped(msg: BookingMessageInput): boolean {
  const from = msg.headers.from ?? "";
  if (toolForSenderDomain(domainOf(addressFrom(from)))) return true;
  if (/\b(calendly|cal\.com)\b/i.test(from.replace(/<[^>]*>/g, ""))) return true;
  return BOOKING_SUBJECT.test(msg.headers.subject ?? "");
}

export function parseBookingEmail(msg: BookingMessageInput, opts: { founderAddress?: string | null } = {}): ParseResult {
  if (!bookingShaped(msg)) return { status: "not_booking" };
  const sender = addressFrom(msg.headers.from);
  const tool = toolForSenderDomain(domainOf(sender));
  if (!tool) return { status: "rejected", tool: "unknown", reason: "lookalike_sender" };
  const passes = dkimPassDomains(msg.headers);
  if (!passes.some((d) => BOOKING_TOOLS[tool].dkimDomains.some((k) => hostIsOrUnder(d, k)))) {
    return { status: "rejected", tool, reason: "no_dkim_pass" };
  }
  const subject = msg.headers.subject ?? "";
  const founder = opts.founderAddress ? opts.founderAddress.toLowerCase() : null;
  const icsText = calendarPart(msg);
  if (icsText) {
    const ev = parseIcs(icsText);
    const p = ev ? fromIcs(tool, ev, subject, founder) : null;
    if (p) {
      // A UTC .ics start carries no zone; the tool's text usually names the invitee's (JOB-24).
      const z = p.zone ? null : (TEXT_ZONE.exec(msg.bodyText ?? "")?.[1] ?? null);
      return z && isValidZone(z) ? { ...p, zone: z } : p;
    }
  }
  const t = fromText(tool, msg.bodyText ?? "", subject);
  if (t) return t;
  return { status: "unknown_format", tool };
}

/** A calendar invitation from any other calendar: only ever a suggestion (F-S5-10). */
export function parseInvitation(msg: BookingMessageInput, opts: { founderAddress?: string | null } = {}): {
  uid: string;
  startsAtMs: number;
  endsAtMs: number | null;
  zone: string | null;
  attendees: string[];
} | null {
  const icsText = calendarPart(msg);
  if (!icsText) return null;
  const ev = parseIcs(icsText);
  if (!ev || !ev.uid || !ev.start || ev.status === "CANCELLED") return null;
  if (ev.method && ev.method !== "REQUEST" && ev.method !== "PUBLISH") return null; // CANCEL, REPLY, …
  const start = icsInstant(ev.start);
  if (!start) return null;
  const end = ev.end ? icsInstant(ev.end) : null;
  const founder = opts.founderAddress?.toLowerCase() ?? null;
  const people = [...new Set([...ev.attendees, ...(ev.organizer ? [ev.organizer] : [])])].filter((a) => a !== founder);
  return { uid: ev.uid, startsAtMs: start.ms, endsAtMs: end && end.ms > start.ms ? end.ms : null, zone: start.zone, attendees: people };
}
