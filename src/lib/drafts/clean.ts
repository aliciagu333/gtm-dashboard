/**
 * Cleaning for pasted text and model output (UI-63, F-S3-02): pasted HTML becomes plain text,
 * hidden elements are dropped (their text never reaches a voice sample or a draft), smart quotes
 * become straight quotes, and invisible characters are removed or, on request, shown.
 * No DOM: runs the same in the browser, a worker and Node.
 */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW_HIDDEN = new Set(["script", "style", "template", "noscript", "head", "title", "svg", "iframe", "object"]);
const PARAGRAPH = new Set(["p", "blockquote", "pre", "ul", "ol", "table", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6"]);
const LINE = new Set(["div", "li", "tr", "header", "footer", "main", "aside", "nav"]);

/** Characters removed from text: zero-width space, word joiner, BOM, soft hyphen, bidi controls. */
const STRIP = /[​⁠﻿­‎‏‪-‮⁦-⁩]/g;
/** Space-like characters that become one plain space. */
const SPACES = /[\t   -   　]/g;

const NAMED: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    const lower = e.toLowerCase();
    if (lower.startsWith("#x")) return safeCodePoint(parseInt(lower.slice(2), 16)) ?? m;
    if (lower.startsWith("#")) return safeCodePoint(parseInt(lower.slice(1), 10)) ?? m;
    return NAMED[lower] ?? m;
  });
}

function safeCodePoint(n: number): string | null {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : null;
}

function isHiddenTag(name: string, attrs: string): boolean {
  if (RAW_HIDDEN.has(name)) return true;
  const a = attrs.toLowerCase();
  return (
    /(^|\s)hidden(\s|=|$|\/)/.test(a) ||
    /aria-hidden\s*=\s*["']?true/.test(a) ||
    /display\s*:\s*none/.test(a) ||
    /visibility\s*:\s*hidden/.test(a) ||
    /font-size\s*:\s*0(?![.\d])/.test(a) ||
    /opacity\s*:\s*0(?![.\d])/.test(a)
  );
}

/** Visible text of an HTML fragment with paragraph and line breaks kept. */
export function htmlToText(html: string): string {
  const stack: Array<{ name: string; hidden: boolean }> = [];
  const hiddenNow = () => stack.some((e) => e.hidden);
  let out = "";
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<\/?([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tok = m[0];
    const name = m[1]?.toLowerCase();
    if (!name) {
      if (tok.startsWith("<!")) continue;
      if (!hiddenNow()) out += tok.replace(/[\r\n]+/g, " ");
      continue;
    }
    const closing = tok.startsWith("</");
    if (closing) {
      const i = stack.map((e) => e.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
    } else if (!VOID.has(name) && !tok.endsWith("/>")) {
      stack.push({ name, hidden: isHiddenTag(name, m[2] ?? "") });
    }
    if (hiddenNow()) continue; // inside a hidden subtree nothing is written
    if (name === "br") out += "\n";
    else if (PARAGRAPH.has(name)) out += "\n\n";
    else if (LINE.has(name)) out += "\n";
  }
  return decodeEntities(out);
}

/** Straight quotes for curly ones (drafts and voice samples keep plain ASCII quotes). */
export function normalizeQuotes(text: string): string {
  return text.replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″]/g, '"');
}

/** Plain-text normalisation: quotes, invisible characters, spaces, line breaks. */
export function cleanText(text: string): string {
  return normalizeQuotes(text)
    .replace(/\r\n?/g, "\n")
    .replace(STRIP, "")
    .replace(SPACES, " ")
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const LOOKS_HTML = /<\/?[a-zA-Z][\w:-]*(?:\s[^>]*)?\/?>|&(?:nbsp|amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i;

/** The paste handler: HTML becomes visible plain text; any paste gets cleanText. */
export function cleanPasted(input: string): string {
  return cleanText(LOOKS_HTML.test(input) ? htmlToText(input) : input);
}

const INVISIBLE_NAMES: Record<string, string> = {
  "​": "ZWSP",
  "‌": "ZWNJ",
  "‍": "ZWJ",
  "⁠": "WJ",
  "﻿": "BOM",
  "­": "SHY",
  " ": "NBSP",
  " ": "NNBSP",
  "‎": "LRM",
  "‏": "RLM",
  "‪": "LRE",
  "‫": "RLE",
  "‬": "PDF",
  "‭": "LRO",
  "‮": "RLO",
  "⁦": "LRI",
  "⁧": "RLI",
  "⁨": "FSI",
  "⁩": "PDI",
  "\t": "TAB",
};

/** Shows invisible characters as [NAME] markers (on request in the editor). */
export function showInvisibles(text: string): string {
  return text.replace(/[​-‏⁠﻿­  ‪-‮⁦-⁩\t]/g, (c) => `[${INVISIBLE_NAMES[c] ?? "U+" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}]`);
}

/** True when text holds characters cleanText would remove (hidden text in a draft). */
export function hasHiddenCharacters(text: string): boolean {
  return new RegExp(STRIP.source).test(text);
}
