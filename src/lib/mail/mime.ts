/**
 * Raw RFC 5322 messages for Gmail's messages.send (EM-62, GC-B6). Every email carries OUR
 * Message-ID (fixed when the outbox row is created, so a resend or a Sent search always uses the
 * same one) and an `X-GTM-Id` header the optional Reply watcher reads to find our threads (D164).
 * Header values are refused if they contain line breaks (header injection, e.g. a hidden Bcc).
 * Every message also carries Reply-To equal to From (EM-15) and the opt-out header
 * `List-Unsubscribe: <mailto:{from}?subject=unsubscribe>` (GC-D6 §0, EM-43): a mailto only,
 * never an https link and never List-Unsubscribe-Post.
 */
import { listUnsubscribeHeader } from "../compliance/optout";

export class MailHeaderError extends Error {
  constructor(field: string, problem = "contains a line break") {
    super(`mail header "${field}" ${problem}`);
    this.name = "MailHeaderError";
  }
}

function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  const d = at >= 0 ? address.slice(at + 1) : "";
  return /^[A-Za-z0-9.-]+$/.test(d) && d.length > 0 ? d.toLowerCase() : "gtm.invalid";
}

/** `<gtm.{uniqueId}@{sender's domain}>`: unique per outbox row, stable across retries. */
export function newMessageId(senderAddress: string, uniqueId: string): string {
  const local = uniqueId.replace(/[^A-Za-z0-9.-]/g, "");
  return `<gtm.${local}@${domainOf(senderAddress)}>`;
}

function clean(field: string, v: string): string {
  if (/[\r\n]/.test(v)) throw new MailHeaderError(field);
  return v;
}

function encodeWord(v: string): string {
  // ASCII stays readable; anything else becomes an RFC 2047 UTF-8 base64 encoded word.
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  return `=?UTF-8?B?${bytesToB64(new TextEncoder().encode(v))}?=`;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function toBase64Url(text: string): string {
  return bytesToB64(new TextEncoder().encode(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** RFC 5322 date in UTC, computed from epoch ms without constructing a Date (CC-25). */
export function rfc5322Date(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const rem = ms - days * 86_400_000;
  // Civil-from-days (Howard Hinnant), valid for the proleptic Gregorian calendar.
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const wd = (((days % 7) + 7 + 4) % 7); // 1970-01-01 was a Thursday
  const hh = Math.floor(rem / 3_600_000);
  const mm = Math.floor((rem % 3_600_000) / 60_000);
  const ss = Math.floor((rem % 60_000) / 1000);
  return `${DAYS[wd]}, ${pad(d)} ${MONTHS[m - 1]} ${y} ${pad(hh)}:${pad(mm)}:${pad(ss)} +0000`;
}

export interface RawMessageInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  gtmId: string;
  dateMs: number;
  inReplyTo?: string | null;
}

/** Build the base64url raw message that messages.send expects. Plain text, UTF-8. */
export function buildRawMessage(m: RawMessageInput): string {
  const lines = [
    `From: ${clean("from", m.from)}`,
    `Reply-To: ${m.from}`,
    `To: ${clean("to", m.to)}`,
    `Subject: ${encodeWord(clean("subject", m.subject))}`,
    `Date: ${rfc5322Date(m.dateMs)}`,
    `Message-ID: ${clean("messageId", m.messageId)}`,
    `X-GTM-Id: ${clean("gtmId", m.gtmId)}`,
  ];
  // No sender address = no working opt-out: refuse to build the message (GC-D6).
  const fromAddress = addressOf(m.from);
  if (!fromAddress) throw new MailHeaderError("from", "has no email address");
  lines.push(`List-Unsubscribe: ${clean("listUnsubscribe", listUnsubscribeHeader(fromAddress))}`);
  if (m.inReplyTo) {
    lines.push(`In-Reply-To: ${clean("inReplyTo", m.inReplyTo)}`, `References: ${m.inReplyTo}`);
  }
  lines.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 8bit");
  const body = m.text.replace(/\r?\n/g, "\r\n");
  return toBase64Url(`${lines.join("\r\n")}\r\n\r\n${body}\r\n`);
}

/** The bare address in a From/To header value ("Dana <dana@x.com>" -> "dana@x.com"). */
export function addressOf(headerValue: string | undefined): string {
  if (!headerValue) return "";
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(headerValue);
  const raw = m ? m[1] : (/[^\s<>"]+@[^\s<>"]+/.exec(headerValue)?.[0] ?? "");
  return raw.trim().toLowerCase();
}
