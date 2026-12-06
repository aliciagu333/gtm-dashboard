/**
 * Visible text of an HTML document (AI-40, AI-32, D159, D160). Used for HTML the browser itself
 * holds (fixtures, founder-pasted or uploaded HTML, reply bodies, and any snapshot stored as
 * text/html); web fetch's own text/plain conversion never comes through here.
 *
 * A small, forgiving tokenizer (no DOM, so it runs the same in the browser, a worker and Node):
 *  - drops hidden subtrees: display:none, visibility:hidden, the `hidden` attribute,
 *    aria-hidden="true", and <script>, <style>, <template>, <noscript>, <head>, <svg>,
 *    <iframe>, <object> content, comments and <meta>; JSON-LD lives in <script>, so it goes too;
 *  - records which page region each piece of text sits in (main/article, nav/header,
 *    footer/aside, other), so company claims can reject navigation and footer text;
 *  - maps every output character back to its index in the HTML (`sourceIndex`), so a quote
 *    found in the visible text gets offsets into the stored snapshot;
 *  - sets `hiddenHeldText` when a dropped element held non-whitespace text (an injection signal
 *    for BP-03c's detector).
 * Entities are left as-is; the quote normaliser decodes them on both sides.
 */

export type Region = "main" | "nav" | "footer" | "other";

export interface RegionSpan {
  start: number;
  end: number;
  region: Region;
}

export interface VisibleText {
  text: string;
  /** For each character of `text`, its index in the input HTML. */
  sourceIndex: number[];
  /** Spans of `text` by page region, in order, covering every character. */
  regions: RegionSpan[];
  hiddenHeldText: boolean;
}

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
const RAW_HIDDEN = new Set(["script", "style", "template", "noscript", "head", "svg", "iframe", "object", "title"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "main", "nav", "header", "footer", "aside", "li", "ul", "ol", "tr", "td", "th",
  "table", "h1", "h2", "h3", "h4", "h5", "h6", "br", "hr", "blockquote", "pre", "dd", "dt", "dl", "figure", "figcaption",
  "form", "label", "body", "html",
]);
const REGION_OF: Record<string, Region> = {
  main: "main",
  article: "main",
  nav: "nav",
  header: "nav",
  footer: "footer",
  aside: "footer",
};

interface Frame {
  tag: string;
  hidden: boolean;
  region: Region | null;
}

function isHiddenByAttrs(attrs: string): boolean {
  const a = attrs.toLowerCase();
  if (/(^|\s)hidden(\s|=|$)/.test(a)) return true;
  if (/aria-hidden\s*=\s*["']?true/.test(a)) return true;
  const style = /style\s*=\s*("([^"]*)"|'([^']*)')/.exec(a);
  const css = style ? (style[2] ?? style[3] ?? "") : "";
  return /display\s*:\s*none/.test(css) || /visibility\s*:\s*hidden/.test(css);
}

export function visibleText(html: string): VisibleText {
  let text = "";
  const sourceIndex: number[] = [];
  const regions: RegionSpan[] = [];
  const stack: Frame[] = [];
  let hiddenHeldText = false;

  const currentHidden = () => stack.some((f) => f.hidden);
  const currentRegion = (): Region => {
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].region) return stack[k].region as Region;
    return "other";
  };
  const emit = (ch: string, at: number) => {
    const region = currentRegion();
    const last = regions[regions.length - 1];
    if (last && last.region === region && last.end === text.length) last.end++;
    else regions.push({ start: text.length, end: text.length + 1, region });
    text += ch;
    sourceIndex.push(at);
  };
  const breakLine = (at: number) => {
    if (text.length > 0 && !/\s$/.test(text)) emit("\n", at);
  };

  let i = 0;
  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const stop = end === -1 ? html.length : end + 3;
      if (/\S/.test(html.slice(i + 4, end === -1 ? html.length : end))) hiddenHeldText = true;
      i = stop;
      continue;
    }
    if (html[i] === "<") {
      const close = html.indexOf(">", i);
      if (close === -1) break;
      const raw = html.slice(i + 1, close);
      const m = /^(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)(\/?)$/.exec(raw.trim());
      if (!m) {
        // "<!doctype …>", "<?xml …>" and stray "<" are not text.
        i = close + 1;
        continue;
      }
      const isEnd = m[1] === "/";
      const tag = m[2].toLowerCase();
      const attrs = m[3] ?? "";
      if (isEnd) {
        for (let k = stack.length - 1; k >= 0; k--) {
          if (stack[k].tag === tag) {
            stack.length = k;
            break;
          }
        }
        if (BLOCK.has(tag)) breakLine(i);
        i = close + 1;
        continue;
      }
      if (BLOCK.has(tag)) breakLine(i);
      if (RAW_HIDDEN.has(tag)) {
        // Skip the raw content up to the matching end tag (script/style content is not HTML).
        const endRe = new RegExp(`</${tag}\\s*>`, "i");
        const rest = html.slice(close + 1);
        const em = endRe.exec(rest);
        const inner = em ? rest.slice(0, em.index) : rest;
        if (/\S/.test(inner.replace(/<[^>]*>/g, ""))) hiddenHeldText = true;
        i = em ? close + 1 + em.index + em[0].length : html.length;
        continue;
      }
      if (!VOID.has(tag) && m[4] !== "/") {
        stack.push({ tag, hidden: isHiddenByAttrs(attrs), region: REGION_OF[tag] ?? null });
      }
      i = close + 1;
      continue;
    }
    // Text: copy it, collapsing runs of whitespace to one space.
    const ch = html[i];
    if (currentHidden()) {
      if (/\S/.test(ch)) hiddenHeldText = true;
    } else if (/\s/.test(ch)) {
      if (text.length > 0 && !/\s$/.test(text)) emit(" ", i);
    } else {
      emit(ch, i);
    }
    i++;
  }
  return { text, sourceIndex, regions, hiddenHeldText };
}

/** The region a visible-text index sits in. */
export function regionAt(v: VisibleText, index: number): Region {
  for (const r of v.regions) if (index >= r.start && index < r.end) return r.region;
  return "other";
}
