/**
 * EM-38: reply bodies in any charset become plain text, safely. Text parts are decoded with their
 * declared charset (ISO-2022-JP, windows-1252, …); an HTML-only reply becomes its visible text
 * (BP-03b's tokenizer: no tags, no hidden, style or script text); attachments are never decoded
 * into the text, only named; a message with no readable text part fails closed with a reason, and
 * the caller still shows it as a manual reply card (never silence).
 */
import { visibleText } from "../compliance/visible-text";

/** Parts larger than this are skipped (named, never decoded). */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** A reply's text is capped; the rest is never shown or sent to a model. */
export const MAX_TEXT_CHARS = 20_000;

export interface MimePart {
  mimeType: string;
  charset?: string;
  filename?: string;
  data: Uint8Array;
}

export type ParsedReply =
  | { ok: true; text: string; skipped: string[] }
  | { ok: false; reason: "no_text_part" | "unknown_charset"; skipped: string[] };

function decode(part: MimePart): string | null {
  const label = (part.charset ?? "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(label, { fatal: false }).decode(part.data);
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

function htmlToText(html: string): string {
  const v = visibleText(html).text;
  return v
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/gi, (_, e: string) => ENTITIES[e.toLowerCase()] ?? "")
    .replace(/&#(\d{1,7});/g, (_, d: string) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ ?\n\s*\n\s*/g, "\n\n")
    .trim();
}

export function parseReplyBody(msg: { headers: Record<string, string>; parts: MimePart[] }): ParsedReply {
  const skipped: string[] = [];
  let plain: string | null = null;
  let html: string | null = null;
  let badCharset = false;
  for (const part of msg.parts) {
    const type = part.mimeType.toLowerCase();
    const isText = (type === "text/plain" || type === "text/html") && !part.filename;
    if (!isText || part.data.byteLength > MAX_ATTACHMENT_BYTES) {
      skipped.push(part.filename ?? type);
      continue;
    }
    const text = decode(part);
    if (text === null) {
      badCharset = true;
      continue;
    }
    if (type === "text/plain" && plain === null) plain = text;
    if (type === "text/html" && html === null) html = text;
  }
  const text = plain !== null ? plain.replace(/\r\n?/g, "\n").trim() : html !== null ? htmlToText(html) : null;
  if (text === null) return { ok: false, reason: badCharset ? "unknown_charset" : "no_text_part", skipped };
  return { ok: true, text: text.slice(0, MAX_TEXT_CHARS), skipped };
}
