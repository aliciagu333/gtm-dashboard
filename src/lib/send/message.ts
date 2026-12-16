/**
 * The final message builder (EM-07…EM-13, EM-59…EM-67, GC-D6, D461): the exact RFC 5322 text
 * handed to Gmail for a sequence step. One recipient; ASCII header lines of at most 78 characters
 * (RFC 2047 encoded words, folded); CRLF everywhere; a quoted-printable text/plain part so long
 * lines wrap and any character survives; our Message-ID and X-GTM-Id (BP-03e); List-Unsubscribe
 * mailto and the visible opt-out line (BP-11) placed before any quoted text; follow-ups threaded
 * with In-Reply-To and References (at most 21) on the same mailbox. Returned base64url-encoded.
 * A message that would leave without its footer is refused here, before any hand-off (EM-65).
 */
import type { Db } from "@/lib/db/open";
import { readLegalIdentity } from "@/lib/legal/identity";
import { composeManualEmail } from "@/lib/manual/actions";
import type { Region } from "@/lib/compliance/region";
import { rfc5322Date } from "@/lib/mail/mime";
import { OPT_OUT_LINE, optOutFooter, unsubscribeMailto } from "@/lib/compliance/optout";

export const MAX_REFERENCES = 21;
/** A sequence email is short; anything above this is a mistake, never sent (EM-12). */
export const MAX_MESSAGE_BYTES = 1024 * 1024;
/** Quoted history is trimmed so the footer is never clipped by Gmail (EM-65: under 60 KB). */
export const MAX_QUOTED_BYTES = 40 * 1024;
const MAX_LINE = 78;

export interface FinalMessageInput {
  from: string;
  fromName?: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  gtmId: string;
  dateMs: number;
  inReplyTo?: string | null;
  references?: readonly string[];
  /** Earlier messages, placed after the footer. */
  quoted?: string;
}

export type BuildCode = "FOOTER_MISSING" | "TOO_LARGE" | "BAD_RECIPIENT" | "BAD_HEADER";
export type FinalMessage = { ok: true; raw: string; encoded: string; bytes: number } | { ok: false; code: BuildCode; message: string };

export const BUILD_MESSAGES: Record<BuildCode, string> = {
  FOOTER_MISSING: "The footer (your name, company, postal address and privacy link) is missing, so this email wasn't sent. Finish your legal details in Settings.",
  TOO_LARGE: "This email is too large to send. Shorten it and approve it again.",
  BAD_RECIPIENT: "This email must go to exactly one valid address.",
  BAD_HEADER: "A line break in the subject or an address isn't allowed.",
};

const enc = new TextEncoder();
const dec = new TextDecoder();
const ADDRESS = /^[^\s@,;:<>"()[\]\\]+@[^\s@,;:<>"()[\]\\]+\.[^\s@,;:<>"()[\]\\]+$/;
const MSG_ID = /^<[^<>\s]+@[^<>\s]+>$/;

function b64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** RFC 2047 B words of at most 39 UTF-8 bytes each, never splitting a character. */
function encodedWords(value: string): string[] {
  const words: string[] = [];
  let chunk = "";
  let n = 0;
  for (const ch of value) {
    const k = enc.encode(ch).length;
    if (n + k > 39 && chunk) {
      words.push(`=?UTF-8?B?${b64(enc.encode(chunk))}?=`);
      chunk = "";
      n = 0;
    }
    chunk += ch;
    n += k;
  }
  if (chunk) words.push(`=?UTF-8?B?${b64(enc.encode(chunk))}?=`);
  return words;
}

/** Fold tokens into a header of lines ≤ 78 characters (continuations start with a space). */
function fold(name: string, tokens: readonly string[]): string {
  const lines: string[] = [];
  let line = `${name}:`;
  for (const t of tokens) {
    if (line.length + 1 + t.length > MAX_LINE && line !== `${name}:`) {
      lines.push(line);
      line = ` ${t}`;
    } else {
      line += ` ${t}`;
    }
  }
  lines.push(line);
  return lines.join("\r\n");
}

function textHeader(name: string, value: string): string {
  const ascii = /^[\x20-\x7e]*$/.test(value) && !/=\?/.test(value);
  if (ascii && name.length + 2 + value.length <= MAX_LINE) return `${name}: ${value}`;
  if (ascii) return fold(name, value.split(/\s+/).filter(Boolean));
  return fold(name, encodedWords(value));
}

/** Decode RFC 2047 encoded words in a header value (adjacent words join without the space). */
export function decodeMimeHeader(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _cs: string, kind: string, data: string) => {
      if (kind.toUpperCase() === "B") return dec.decode(fromB64(data));
      const bytes: number[] = [];
      const s = data.replace(/_/g, " ");
      for (let i = 0; i < s.length; i++) {
        if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
          bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
          i += 2;
        } else bytes.push(s.charCodeAt(i));
      }
      return dec.decode(new Uint8Array(bytes));
    });
}

/** Quoted-printable (RFC 2045 §6.7): lines ≤ 76 with soft breaks; CRLF line ends. */
export function encodeQuotedPrintable(text: string): string {
  const out: string[] = [];
  for (const srcLine of text.split("\n")) {
    const bytes = enc.encode(srcLine);
    let line = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      const last = i === bytes.length - 1;
      let tok: string;
      if ((b === 0x20 || b === 0x09) && !last) tok = String.fromCharCode(b);
      else if (b >= 33 && b <= 126 && b !== 61) tok = String.fromCharCode(b);
      else tok = `=${b.toString(16).toUpperCase().padStart(2, "0")}`;
      if (line.length + tok.length > 75) {
        out.push(`${line}=`);
        line = "";
      }
      line += tok;
    }
    out.push(line);
  }
  return out.join("\r\n");
}

export function decodeQuotedPrintable(qp: string): string {
  const s = qp.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const c = s.charCodeAt(i);
      if (c < 128) bytes.push(c);
      else for (const x of enc.encode(s[i])) bytes.push(x);
    }
  }
  return dec.decode(new Uint8Array(bytes));
}

/** The plain text of a built message's text/plain part, with LF line ends. */
export function decodeTextPart(raw: string): string {
  const cut = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, cut).toLowerCase();
  const body = raw.slice(cut + 4);
  const text = /content-transfer-encoding:\s*quoted-printable/.test(head)
    ? decodeQuotedPrintable(body)
    : /content-transfer-encoding:\s*base64/.test(head)
      ? dec.decode(fromB64(body.replace(/\s+/g, "")))
      : body;
  return text.replace(/\r\n/g, "\n");
}

function normalize(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** At most 21 ids: the first (thread root) and the newest 20 (RFC 5322 §3.6.4, EM-11). */
export function trimReferences(refs: readonly string[]): string[] {
  const ids = refs.filter((r) => MSG_ID.test(r));
  if (ids.length <= MAX_REFERENCES) return ids;
  return [ids[0], ...ids.slice(ids.length - (MAX_REFERENCES - 1))];
}

function trimQuoted(q: string): string {
  const bytes = enc.encode(q);
  if (bytes.length <= MAX_QUOTED_BYTES) return q;
  const cut = dec.decode(bytes.subarray(0, MAX_QUOTED_BYTES)).replace(/\uFFFD+$/, "");
  return `${cut.slice(0, cut.lastIndexOf("\n") > 0 ? cut.lastIndexOf("\n") : cut.length)}\n> [earlier messages trimmed]`;
}

function toBase64Url(raw: string): string {
  return b64(enc.encode(raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildFinalMessage(m: FinalMessageInput): FinalMessage {
  const to = (m.to ?? "").trim();
  if (!ADDRESS.test(to)) return { ok: false, code: "BAD_RECIPIENT", message: BUILD_MESSAGES.BAD_RECIPIENT };
  const from = (m.from ?? "").trim();
  for (const v of [from, m.subject, m.messageId, m.gtmId, m.fromName ?? "", m.inReplyTo ?? ""]) {
    if (/[\r\n\u0000]/.test(v)) return { ok: false, code: "BAD_HEADER", message: BUILD_MESSAGES.BAD_HEADER };
  }
  if (!ADDRESS.test(from) || !MSG_ID.test(m.messageId)) return { ok: false, code: "BAD_HEADER", message: BUILD_MESSAGES.BAD_HEADER };

  // Founder's text, then the opt-out footer, then any quote: the footer is never below the quote.
  let text = normalize(m.text).replace(/\s+$/, "");
  if (!text.includes(OPT_OUT_LINE)) text = `${text}\n\n${optOutFooter(from)}`;
  if (m.quoted && m.quoted.trim()) text = `${text}\n\n${trimQuoted(normalize(m.quoted))}`;

  const refs = trimReferences([...(m.references ?? []), ...(m.inReplyTo && !(m.references ?? []).includes(m.inReplyTo) ? [m.inReplyTo] : [])]);
  const fromHeader = m.fromName && m.fromName.trim()
    ? fold("From", [...(/^[\x20-\x7e]*$/.test(m.fromName) ? [`"${m.fromName.replace(/["\\]/g, "")}"`] : encodedWords(m.fromName.trim())), `<${from}>`])
    : `From: ${from}`;
  const head = [
    fromHeader,
    `To: ${to}`,
    textHeader("Subject", m.subject),
    `Date: ${rfc5322Date(m.dateMs)}`,
    `Message-ID: ${m.messageId}`,
    textHeader("X-GTM-Id", m.gtmId),
    ...(m.inReplyTo && MSG_ID.test(m.inReplyTo) ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    ...(refs.length ? [fold("References", refs)] : []),
    `Reply-To: ${from}`,
    `List-Unsubscribe: <${unsubscribeMailto(from)}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: quoted-printable",
  ].join("\r\n");
  const raw = `${head}\r\n\r\n${encodeQuotedPrintable(text)}\r\n`;
  const bytes = enc.encode(raw).length;
  if (bytes > MAX_MESSAGE_BYTES) return { ok: false, code: "TOO_LARGE", message: BUILD_MESSAGES.TOO_LARGE };
  return { ok: true, raw, encoded: toBase64Url(raw), bytes };
}

/** True when the body still carries the footer the legal identity requires (GC-F1, EM-65). */
export function footerIntact(body: string, legal: { companyName: string; postalAddress: string; privacyUrl: string } | null): boolean {
  if (!legal) return false;
  const parts = [legal.companyName, legal.postalAddress, legal.privacyUrl].map((s) => (s ?? "").trim());
  if (parts.some((p) => !p)) return false;
  return parts.every((p) => body.includes(p));
}

export type StepMessage =
  | { ok: true; raw: string; encoded: string; bytes: number; threadId: string | null; inReplyTo: string | null; references: string[]; to: string; subject: string; text: string }
  | { ok: false; code: BuildCode | "NOT_FOUND"; message: string };

interface StepRow {
  step_id: string;
  workspace_id: string;
  sequence_id: string;
  step_no: number;
  email: string | null;
  subject: string | null;
  body: string | null;
  mailbox_address: string | null;
  mailbox_id: string | null;
  from_address: string | null;
  region: Region | null;
}

/**
 * The message for one sequence step, threaded on the earlier sends of the same sequence and
 * mailbox (EM-60: same thread, In-Reply-To and References to our own Message-IDs, same subject).
 * Message-ID comes from the outbox row when it exists; a preview uses a placeholder id.
 */
export async function buildStepMessage(db: Db, i: { stepId: string; nowMs: number; messageId?: string; gtmId?: string }): Promise<StepMessage> {
  const r = await db.query<StepRow>(
    `select s.id as step_id, s.workspace_id, s.sequence_id, s.step_no, p.email, p.region,
            b.subject, b.body, m.address as mailbox_address, m.id as mailbox_id, m.from_address
       from sequence_steps s
       join sequences q on q.id = s.sequence_id
       left join people p on p.id = s.person_id
       left join lateral (select subject, body from message_bodies mb where mb.step_id = s.id
                           order by mb.version desc, mb.created_at desc, mb.id desc limit 1) b on true
       left join lateral (select x.id, x.address, x.from_address from mailboxes x
                           where x.workspace_id = s.workspace_id and (q.mailbox_id is null or x.id = q.mailbox_id)
                           order by x.created_at, x.id limit 1) m on true
      where s.id = $1`,
    [i.stepId],
  );
  const row = r.rows[0];
  if (!row || !row.body || !row.email || !row.mailbox_address) return { ok: false, code: "NOT_FOUND", message: "This step has no email to send." };

  // D463: the footer and region notice are BP-11's (composeManualEmail, the same as the send path);
  // without a complete legal identity no footer can be built, so the message is blocked (EM-65, GC-F1).
  const li = await readLegalIdentity(db, row.workspace_id);
  const founder = (row.from_address?.trim() || row.mailbox_address).toLowerCase();
  if (!li || ![li.legalEntity, li.postalAddress, li.privacyUrl].every((x) => (x ?? "").trim())) {
    return { ok: false, code: "FOOTER_MISSING", message: BUILD_MESSAGES.FOOTER_MISSING };
  }
  const text = composeManualEmail(row.body, li, founder, row.region ?? "unknown");
  const legal = { companyName: li.legalEntity, postalAddress: li.postalAddress, privacyUrl: li.privacyUrl, senderName: undefined as string | undefined };
  if (!footerIntact(text, legal)) return { ok: false, code: "FOOTER_MISSING", message: BUILD_MESSAGES.FOOTER_MISSING };

  // Earlier sends of this sequence on the same mailbox, oldest first (our own Message-IDs).
  const earlier = await db.query<{ message_id: string; thread_id: string | null; subject: string | null }>(
    `select x.message_id, x.provider_thread_id as thread_id, c.subject
       from sends x
       join sequence_steps s2 on s2.id = x.step_id
       left join send_contents c on c.send_id = x.id
      where s2.sequence_id = $1 and s2.step_no < $2 and x.mailbox_id = $3 and x.status = 'sent'
      order by s2.step_no, x.sent_at`,
    [row.sequence_id, row.step_no, row.mailbox_id],
  );
  const refs = earlier.rows.map((e) => e.message_id);
  const inReplyTo = refs.length ? refs[refs.length - 1] : null;
  const threadId = earlier.rows.find((e) => e.thread_id)?.thread_id ?? null;
  // Keep the thread's subject (EM-60, EM-61): a follow-up reuses the first email's subject.
  const subject = earlier.rows[0]?.subject ?? row.subject ?? "";
  const built = buildFinalMessage({
    from: row.mailbox_address,
    fromName: legal?.senderName,
    to: row.email,
    subject,
    text,
    messageId: i.messageId ?? `<preview.${row.step_id}@gtm.invalid>`,
    gtmId: i.gtmId ?? row.step_id,
    dateMs: i.nowMs,
    inReplyTo,
    references: refs,
  });
  if (!built.ok) return built;
  return { ...built, threadId, inReplyTo, references: trimReferences(refs), to: row.email, subject, text };
}
