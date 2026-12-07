/**
 * "Couldn't read" outcomes for a fetched page (WEB-09, WEB-10, WEB-13, WEB-23; D158, D159).
 * Web fetch does not expose the HTTP status, so the outcome comes from the tool's error code
 * (classifyFetchError) or from the page text (classifyPage). Anything but "ok" means no fact can
 * be stored from the page; the reason is a plain sentence for the founder.
 * The signatures are short, specific phrases checked only on short pages, so an article that
 * merely mentions "404" or Cloudflare is still read.
 */
import type { PageOutcome } from "../contracts/research";
import { visibleText } from "../compliance/visible-text";

export type { PageOutcome };

export interface PageVerdict {
  outcome: PageOutcome;
  reason: string | null;
}

/** Below this many letters or digits a page holds no usable text. */
export const MIN_TEXT_CHARS = 40;
/** Signatures for challenge, shell and not-found pages count only on pages shorter than this. */
const SHORT_PAGE_CHARS = 2_000;

const CHALLENGE = [
  /just a moment\.\.\./i,
  /checking (if the site connection is secure|your browser)/i,
  /verify you are (a )?human/i,
  /attention required!? \| cloudflare/i,
  /\bcf-chl-|__cf_chl_|cf_chl_opt/i,
  /ddos protection by/i,
  /please complete the security check/i,
  /enable cookies and reload/i,
  /are you a robot\?/i,
  /access denied[\s\S]{0,200}(reference #|ray id)/i,
];
const JS_SHELL = [
  /you need to enable javascript/i,
  /please (turn on|enable) javascript/i,
  /javascript (is )?(required|disabled)/i,
  /this (app|site|page) (requires|works best with) javascript/i,
  /<div id=["'](root|__next|app|__nuxt|svelte)["'][^>]*>\s*<\/div>/i,
];
const PAYWALL = [
  /subscribe to (continue|keep) reading/i,
  /(to continue reading|to read the full (article|story)),? (please )?(subscribe|sign in|log in)/i,
  /already a subscriber\?/i,
  /this (article|story|content) is (only )?(for|available to) (subscribers|members)/i,
  /you('ve| have) reached your (free )?(article|story) limit/i,
  /sign in to read the full (article|story)/i,
  /subscribe now to read/i,
];
const NOT_FOUND = [
  /\b404\b/,
  /page (was )?not found/i,
  /page (you('re| are) looking for )?(doesn['’]t|does not|no longer) exists?/i,
  /(couldn['’]t|could not|can['’]t|cannot) find (the|that|this) page/i,
  /this page (is )?no longer available/i,
  /\bnot found\b/i,
];

const matchesAny = (res: RegExp[], s: string) => res.some((r) => r.test(s));

/** Classify a fetched document by its text (and its HTML, for text/html). */
export function classifyPage(input: { text: string; title?: string | null; mediaType?: string | null }): PageVerdict {
  const raw = input.text ?? "";
  const isHtml = /^(text\/html|application\/xhtml\+xml)\b/i.test(input.mediaType ?? "");
  const visible = isHtml ? visibleText(raw).text : raw;
  const head = `${input.title ?? ""}\n${visible}`;
  const contentChars = (visible.match(/[\p{L}\p{N}]/gu) ?? []).length;
  const short = visible.length < SHORT_PAGE_CHARS;

  if (raw.trim() === "") return { outcome: "unreadable", reason: "The page was empty." };
  if (short && matchesAny(CHALLENGE, `${head}\n${raw}`)) {
    return { outcome: "blocked", reason: "The site blocks automated access (a bot check page came back)." };
  }
  if (short && matchesAny(NOT_FOUND, head.slice(0, 400))) {
    return { outcome: "not_found", reason: "The page says it was not found." };
  }
  if ((short && matchesAny(JS_SHELL, isHtml ? raw : head)) || contentChars < MIN_TEXT_CHARS) {
    return { outcome: "js_required", reason: "The page had almost no text; it needs JavaScript to show its content." };
  }
  if (matchesAny(PAYWALL, head)) {
    return { outcome: "partial", reason: "Only a teaser was readable; the rest is behind a paywall or sign-in." };
  }
  return { outcome: "ok", reason: null };
}

/** Classify a web fetch tool error code (Anthropic web fetch docs, read 2026-12-06). */
export function classifyFetchError(errorCode: string): PageVerdict {
  const code = errorCode || "unknown";
  switch (code) {
    case "url_not_accessible":
      return { outcome: "unreadable", reason: `The page could not be reached (${code}).` };
    case "unsupported_content_type":
      return { outcome: "unreadable", reason: `The page is a kind of file that can't be read (${code}).` };
    case "content_too_large":
      return { outcome: "unreadable", reason: `The page is too large to read (${code}).` };
    case "url_not_allowed":
      return { outcome: "blocked", reason: `The page is on a blocked site (${code}).` };
    default:
      return { outcome: "unreadable", reason: `The page could not be read (${code}).` };
  }
}
