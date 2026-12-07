/**
 * The quote checker (GC-F4, AI-40, WEB-30, WEB-31, WEB-32; D159). A fact is verified only when
 * its quote is found in the stored snapshot of its source, never on a refetch.
 *
 * Matching normalises both sides identically, in the order WEB-30 gives: decode entities → NFC
 * → map quote, dash and space variants → strip soft hyphens and zero-width characters →
 * collapse whitespace → casefold. It never uses NFKC (WEB-31): ½, full-width digits and
 * superscripts stay distinct, so digits must match exactly. A hyphen at a line break matches
 * with or without the hyphen ("co-\noperate" = "co-operate", "engi-\nneering" = "engineering").
 *
 * Bounds (D159, AI-40, AGENTS §0.5): a quote is kept if it has 8+ words or 40+ characters, and
 * at most 14 words. For text/html snapshots only visible text counts, and a match in
 * navigation or footer text is rejected for company claims. Offsets point into the original
 * snapshot so the evidence card can show the exact span.
 */
import { visibleText, regionAt, type Region } from "./visible-text";

export const QUOTE_MIN_WORDS = 8;
export const QUOTE_MIN_CHARS = 40;
export const QUOTE_MAX_WORDS = 14;

export type QuoteReason = "ok" | "too_short" | "too_long" | "not_found" | "region_rejected" | "empty";
export type QuoteRegion = Region | "unknown";

export interface QuoteCheck {
  ok: boolean;
  reason: QuoteReason;
  /** Offsets of the matched span in the snapshot as stored (null when not found). */
  start: number | null;
  end: number | null;
  /** Where the match sits: main/nav/footer/other for HTML, unknown for plain text. */
  region: QuoteRegion;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "­",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  hellip: "…", zwj: "‍", zwnj: "‌", thinsp: " ", ensp: " ", emsp: " ",
};

// The small explicit mapping table (WEB-30). Nothing here touches digits or number forms.
const MAP: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "‹": "'", "›": "'", "′": "'",
  "“": '"', "”": '"', "„": '"', "‟": '"', "«": '"', "»": '"', "″": '"',
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-", "⁃": "-",
  "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st",
  "…": "...",
};
const SPACE_RE = /[\s   -   　]/u;
const STRIP_RE = /[­᠎​-‍⁠﻿]/u;
const MARK_RE = /\p{M}/u;
const BREAK_HYPHEN_RE = /^-[ \t]*\r?\n\s*/;
const ENTITY_RE = /^&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/;

interface Normalized {
  text: string;
  /** For each normalised character, the [start, end) span of the input it came from. */
  from: number[];
  to: number[];
}

/** Decode one entity at `i`, or null. */
function entityAt(s: string, i: number): { value: string; length: number } | null {
  const m = ENTITY_RE.exec(s.slice(i, i + 12));
  if (!m) return null;
  const body = m[1];
  let value: string | undefined;
  if (body[0] === "#") {
    const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (code > 0 && code <= 0x10ffff) value = String.fromCodePoint(code);
  } else {
    value = ENTITIES[body.toLowerCase()];
  }
  return value === undefined ? null : { value, length: m[0].length };
}

/**
 * Normalise `input`, keeping a map back to it. `dropBreakHyphen` chooses how a hyphen at a line
 * break reads: removed (true) or kept as "-" (false).
 */
function normalize(input: string, dropBreakHyphen: boolean): Normalized {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  let pendingSpace: { at: number } | null = null;

  const push = (s: string, a: number, b: number) => {
    if (pendingSpace && text.length > 0) {
      text += " ";
      from.push(pendingSpace.at);
      to.push(pendingSpace.at + 1);
    }
    pendingSpace = null;
    for (const c of s) {
      text += c;
      from.push(a);
      to.push(b);
    }
  };

  let i = 0;
  while (i < input.length) {
    if (input[i] === "-") {
      const br = BREAK_HYPHEN_RE.exec(input.slice(i, i + 64));
      if (br) {
        if (!dropBreakHyphen) push("-", i, i + 1);
        i += br[0].length;
        continue;
      }
    }
    // One unit: an entity, or a code point plus its combining marks.
    let unit: string;
    let len: number;
    const ent = input[i] === "&" ? entityAt(input, i) : null;
    if (ent) {
      unit = ent.value;
      len = ent.length;
    } else {
      const cp = input.codePointAt(i) ?? 0;
      unit = String.fromCodePoint(cp);
      len = unit.length;
      while (i + len < input.length && MARK_RE.test(input[i + len])) {
        unit += input[i + len];
        len++;
      }
    }
    const start = i;
    i += len;
    let out = "";
    for (const c of unit.normalize("NFC")) {
      if (STRIP_RE.test(c)) continue;
      if (SPACE_RE.test(c)) {
        out += " ";
        continue;
      }
      out += (MAP[c] ?? c).toLowerCase();
    }
    // Spaces collapse into one pending space; leading spaces are dropped.
    for (const piece of out.split(/( )/)) {
      if (piece === "") continue;
      if (piece === " ") {
        if (!pendingSpace) pendingSpace = { at: start };
        continue;
      }
      push(piece, start, start + len);
    }
  }
  return { text, from, to };
}

/** The normalised form used for matching (both quote and page go through it). */
export function normalizeForMatch(s: string): string {
  return normalize(s, false).text;
}

/** Words in a normalised quote: runs that hold a letter or a digit. */
export function quoteWords(normalized: string): number {
  return normalized.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Length bounds alone (D159), for callers that check a quote before any page is at hand. */
export function quoteBounds(quote: string): "ok" | "too_short" | "too_long" | "empty" {
  const q = normalizeForMatch(quote);
  const words = quoteWords(q);
  if (words === 0) return "empty";
  if (words > QUOTE_MAX_WORDS) return "too_long";
  if (words < QUOTE_MIN_WORDS && q.length < QUOTE_MIN_CHARS) return "too_short";
  return "ok";
}

function allIndexes(hay: string, needle: string): number[] {
  const out: number[] = [];
  let at = hay.indexOf(needle);
  while (at !== -1) {
    out.push(at);
    at = hay.indexOf(needle, at + 1);
  }
  return out;
}

const REJECTED_REGIONS = new Set<QuoteRegion>(["nav", "footer"]);

export function checkQuote(input: { quote: string; snapshot: string; mediaType: string | null }): QuoteCheck {
  const none = (reason: QuoteReason): QuoteCheck => ({ ok: false, reason, start: null, end: null, region: "unknown" });
  const bounds = quoteBounds(input.quote);
  if (bounds !== "ok") return none(bounds);
  const q = normalizeForMatch(input.quote);

  const isHtml = /^(text\/html|application\/xhtml\+xml)\b/i.test(input.mediaType ?? "");
  const visible = isHtml ? visibleText(input.snapshot) : null;
  const haystack = visible ? visible.text : input.snapshot;

  let rejected: QuoteCheck | null = null;
  for (const drop of [false, true]) {
    const n = normalize(haystack, drop);
    for (const at of allIndexes(n.text, q)) {
      const hs = n.from[at];
      const he = n.to[at + q.length - 1];
      let start = hs;
      let end = he;
      let region: QuoteRegion = "unknown";
      if (visible) {
        region = regionAt(visible, hs);
        start = visible.sourceIndex[hs];
        end = visible.sourceIndex[he - 1] + 1;
      }
      const hit: QuoteCheck = { ok: true, reason: "ok", start, end, region };
      if (!REJECTED_REGIONS.has(region)) return hit;
      rejected ??= { ...hit, ok: false, reason: "region_rejected" };
    }
  }
  return rejected ?? none("not_found");
}
