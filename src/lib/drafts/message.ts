/**
 * The draft's message preview (EM-09, EM-13, EM-65; BP-12b builds the final send on top of this).
 * One MIME builder from plain UTF-8 strings: header lines are ASCII and at most 78 characters
 * (RFC 2047 encoded words for non-ASCII, folded), the body is a base64 text/plain part made from
 * the same text as the draft, and the MIME boundary never occurs in the content.
 * The footer always sits before any quoted history and is never trimmed (EM-65).
 */

export interface RawMessageInput {
  fromName: string;
  fromAddress: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  gtmId: string;
  dateMs: number;
  inReplyTo?: string;
  references?: string[];
}

const MAX_LINE = 78;
const enc = new TextEncoder();

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function utf8Base64(s: string): string {
  return bytesToBase64(enc.encode(s));
}

function base64url(s: string): string {
  return utf8Base64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function assertHeaderSafe(name: string, v: string): void {
  if (/[\r\n\u0000]/.test(v)) throw new Error(`${name} has a line break`);
}

/** RFC 2047 B-encoded words of at most 39 UTF-8 bytes each, never splitting a code point. */
function encodedWords(value: string): string[] {
  const words: string[] = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const ch of value) {
    const n = enc.encode(ch).length;
    if (chunkBytes + n > 39 && chunk) {
      words.push(`=?UTF-8?B?${utf8Base64(chunk)}?=`);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += n;
  }
  if (chunk) words.push(`=?UTF-8?B?${utf8Base64(chunk)}?=`);
  return words;
}

/** Folds tokens into header lines of at most 78 characters ("Name: " counts on the first). */
function foldHeader(name: string, tokens: string[]): string {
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

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

function unstructured(name: string, value: string): string {
  assertHeaderSafe(name, value);
  const plain = PRINTABLE_ASCII.test(value) && !/=\?/.test(value);
  const tokens = plain ? value.split(/ +/).filter(Boolean) : encodedWords(value);
  const folded = foldHeader(name, tokens.length ? tokens : [""]);
  if (folded.split("\r\n").every((l) => l.length <= MAX_LINE)) return folded;
  return foldHeader(name, encodedWords(value)); // an over-long ASCII word: encode it
}

function mailbox(name: string, address: string): string[] {
  assertHeaderSafe("From", name);
  assertHeaderSafe("From", address);
  if (!/^[^\s<>@",;]+@[^\s<>@",;]+$/.test(address)) throw new Error("invalid address");
  const addr = `<${address}>`;
  if (!name) return [addr];
  if (PRINTABLE_ASCII.test(name) && !/=\?/.test(name)) {
    const atom = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]+$/.test(name);
    const phrase = atom ? name : `"${name.replace(/(["\\])/g, "\\$1")}"`;
    if (phrase.length + addr.length + 7 <= MAX_LINE) return [phrase, addr];
  }
  return [...encodedWords(name), addr];
}

/** RFC 5322 date in UTC from epoch ms, by civil-calendar arithmetic (no Date object, CC-25). */
function rfc5322Date(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const secs = Math.floor((ms - days * 86_400_000) / 1000);
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  const weekday = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][((days % 7) + 7) % 7];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n: number) => String(n).padStart(2, "0");
  return `${weekday}, ${p(day)} ${months[month - 1]} ${year} ${p(Math.floor(secs / 3600))}:${p(Math.floor(secs / 60) % 60)}:${p(secs % 60)} +0000`;
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function wrap76(b64: string): string {
  return b64.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

/** The raw RFC 5322 message, base64url-encoded as Gmail's messages.send expects. */
export function draftToRawMessage(m: RawMessageInput): string {
  for (const [k, v] of Object.entries({ to: m.to, messageId: m.messageId, gtmId: m.gtmId, inReplyTo: m.inReplyTo ?? "" })) assertHeaderSafe(k, v);
  const text = m.text.replace(/\r\n?/g, "\n").replace(/\n/g, "\r\n");
  let boundary = "";
  for (let i = 0; !boundary || text.includes(boundary); i++) boundary = `=_gtm_${fnv1a(`${m.gtmId}:${i}:${text}`)}_${i}`;
  const headers = [
    foldHeader("From", mailbox(m.fromName, m.fromAddress)),
    foldHeader("To", [`<${m.to}>`]),
    unstructured("Subject", m.subject),
    `Date: ${rfc5322Date(m.dateMs)}`,
    `Message-ID: ${m.messageId}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    ...(m.references?.length ? [foldHeader("References", m.references.map((r) => (assertHeaderSafe("References", r), r)))] : []),
    `X-GTM-Id: ${m.gtmId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(utf8Base64(text)),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return base64url(`${headers.join("\r\n")}\r\n\r\n${body}`);
}

export const MAX_BODY_BYTES = 60 * 1024;

/**
 * Body, then the footer, then quoted history (EM-65). Quoted history is trimmed by whole lines to
 * keep the message under the clip size; the body and footer never are.
 */
export function composeBodyWithFooter(p: { body: string; footer: string; quoted?: string; maxBytes?: number }): string {
  const max = p.maxBytes ?? MAX_BODY_BYTES;
  const head = `${p.body.trimEnd()}\n\n${p.footer.trim()}`;
  if (!p.quoted?.trim()) return head;
  const bytes = (s: string) => enc.encode(s).length;
  const room = max - bytes(head) - 2;
  if (room <= 0) return head;
  const lines = p.quoted.split("\n");
  const kept: string[] = [];
  let used = 0;
  for (const l of lines) {
    const n = bytes(l) + 1;
    if (used + n > room) break;
    kept.push(l);
    used += n;
  }
  return kept.length ? `${head}\n\n${kept.join("\n")}` : head;
}

/** The plain text of a draft: greeting, sentences, sign-off, then the footer block. */
export function draftPlainText(d: { greeting: string; sentences: Array<{ text: string }>; signoff: string; footer: string }): string {
  return composeBodyWithFooter({ body: [d.greeting, d.sentences.map((s) => s.text).join(" "), d.signoff].filter((x) => x.trim()).join("\n\n"), footer: d.footer });
}
