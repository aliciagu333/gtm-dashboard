/**
 * Draft rules checked by code (F-S3-02, GC-F1, GC-F4, AI-30, AI-36, EM-58, EM-61, EM-66, UI-61).
 * A draft with any problem can never become `ready`. Word counts cover greeting, sentences and
 * sign-off, never the footer (D391), through the one shared counter (UI-61).
 */
import { countWords, wordLimitFor } from "./words";
import { claimProblems, type DraftDocLike, type ProofLike } from "./claims";
import { footerParts, isPlaceholderFooter } from "../compliance/footer";
import { hasHiddenCharacters } from "./clean";

export interface RuleContext {
  proof: ProofLike[];
  /** The founder's own domain: links and addresses on it are allowed. */
  ownDomain: string;
  /** The founder's booking link: allowed as a link prefix. */
  bookingUrl: string;
  /** System prompt and rubric texts: no canary and no 12-word run of them may appear (AI-36). */
  promptTexts: string[];
  /** The sequence's first subject: follow-ups must use "Re: " + it (EM-61). */
  firstSubject?: string;
  /** Verified evidence URLs that may be linked (AI-30). */
  evidenceUrls?: string[];
  /** Unverified sentences the Owner acknowledged ("Keep as is"). */
  acknowledged?: number[];
  /** Clock for stale-wording checks (AI-41); skipped when absent. */
  nowMs?: number;
  /** The footer rendered from legal_identity: when given, the draft's footer must equal it. */
  expectedFooter?: string;
}

export type ProblemCode =
  | "too_long"
  | "too_short"
  | "two_asks"
  | "invented_connection"
  | "banned_line"
  | "footer_missing"
  | "footer_identity_missing"
  | "footer_address_missing"
  | "footer_optout_missing"
  | "footer_unsubscribe_missing"
  | "footer_privacy_missing"
  | "footer_altered"
  | "placeholder_footer"
  | "tracking"
  | "html_markup"
  | "hidden_characters"
  | "link_not_allowed"
  | "address_not_allowed"
  | "prompt_leak"
  | "subject_missing"
  | "subject_changed"
  | "subject_invalid"
  | "bare_time"
  | "unverified_fact"
  | "excerpt_not_found"
  | "card_flagged_wrong"
  | "stale_recent_wording"
  | "unknown_claim"
  | "proof_above_permission";

export interface Problem {
  code: ProblemCode;
  message: string;
  sentence?: number;
}

export interface RuleResult {
  ok: boolean;
  problems: Problem[];
  wordCount: number;
}

// ---- patterns -------------------------------------------------------------------------------

const ASK_PHRASE = /\b(could|can|would|will) you\b|\blet me know\b|\bintroduce me\b|\b(book|grab|find) (a|some) time\b|\bput me in touch\b/i;

const INVENTED_CONNECTION = [
  /\bmutual (friend|connection|contact|acquaintance)s?\b/i,
  /\bour mutual\b/i,
  /\b(suggested|recommended) (that )?(I|we) (reach out|contact|get in touch|email|write|connect)/i,
  /\breferred (me|us) to you\b/i,
  /\btold me to (reach out|contact|get in touch|email|write)\b/i,
  /\bfriend of (yours|mine)\b/i,
  /\b(we|you and I) (met|spoke|talked|chatted) (at|in|last|on|during)\b/i,
  /\bas (we|you) discussed\b/i,
  /\bfollowing (up on )?our (call|conversation|chat|meeting)\b/i,
  /\byou (may|might) remember me\b/i,
  /\bintroduced (me|us) to you\b/i,
];

const BANNED = [
  /\bjust (following|checking|circling) (up|back|in)\b/i,
  /\b(hope|trust) (this|the|my) (email|message|note) finds you\b/i,
  /\bnever heard back\b/i,
  /\bhaven'?t heard back\b/i,
  /\bcircling back\b/i,
  /\bbumping (this|my)\b/i,
  /\btouching base\b/i,
  /\bper my (last|previous) (email|message|note)\b/i,
  /\bdid you (get|have) a chance\b/i,
  /\bi know you(?:'| a)re (busy|swamped)\b/i,
  /\bsorry to bother\b/i,
  /\blast (attempt|chance)\b/i,
];

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'()]+/gi;
const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const PHONE_RE = /(?:\+\d[\d\s().-]{6,}\d)|(?:\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b)/g;
const TRACKING_PARAMS = /^(utm_[a-z]+|mc_cid|mc_eid|fbclid|gclid|dclid|msclkid|_hsenc|_hsmi|mkt_tok|trk|ref_id|yclid|igshid|oly_enc_id|oly_anon_id|vero_id|__s)$/i;
const REDIRECTOR_HOST = /^(t\.co|bit\.ly|lnkd\.in|ow\.ly|tinyurl\.com|goo\.gl|buff\.ly|rebrand\.ly|click\.|links?\.|track(ing)?\.|email\.|em\.|e\.|go\.|r\.|l\.)/i;
const TIME_RE = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)(?![\p{L}])|\b\d{1,2}:\d{2}\b|\b(noon|midnight)\b/giu;
const ZONE_RE = /\b(?:\p{Lu}[\p{L}]+(?: \p{Lu}[\p{L}]+)? time|your time|local time|time zone|UTC|GMT|PT|PST|PDT|ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|AKST|HST|BST|WET|WEST|CET|CEST|EET|EEST|IST|JST|KST|AEST|AEDT|NZST|NZDT|SGT|HKT)\b|\bUTC[+-]\d/u;

function hostOf(raw: string): { host: string; url: URL } | null {
  try {
    const url = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw);
    return { host: url.hostname.toLowerCase().replace(/\.$/, ""), url };
  } catch {
    return null;
  }
}

function cleanUrl(raw: string): string {
  return raw.replace(/[.,;:!?]+$/, "");
}

function onDomain(host: string, domain: string): boolean {
  const d = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!d) return false;
  const h = host.replace(/^www\./, "");
  return h === d || h.endsWith("." + d);
}

function normUrl(u: string): string {
  return u.trim().replace(/\/+$/, "").toLowerCase();
}

/** A rewritten or tracked link: a redirect wrapper, an embedded URL, or click/campaign ids (EM-58). */
export function isTrackedLink(raw: string): boolean {
  const p = hostOf(raw);
  if (!p) return false;
  const { host, url } = p;
  if (/(^|\.)google\.[a-z.]+$/.test(host) && /^\/url/.test(url.pathname)) return true;
  if (REDIRECTOR_HOST.test(host)) return true;
  for (const [k, v] of url.searchParams) {
    if (TRACKING_PARAMS.test(k)) return true;
    if (/^(https?:|www\.)/i.test(v.trim())) return true;
  }
  if (/https?(:|%3A)/i.test(url.pathname.slice(1)) || /%2F%2F/i.test(url.pathname)) return true;
  return false;
}

function hasTrackingMarkup(text: string): boolean {
  return /<\s*img\b/i.test(text) || /!\[[^\]]*\]\([^)]*\)/.test(text) || /<\s*(iframe|object|embed|link|script)\b/i.test(text) || /\b(width|height)\s*=\s*["']?[01]["'\s>]/i.test(text);
}

function words12(text: string): string[] {
  return text.toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function promptLeak(text: string, promptTexts: string[]): boolean {
  if (!promptTexts.length) return false;
  for (const p of promptTexts) {
    for (const c of p.match(/\bCANARY-[A-Za-z0-9-]+/g) ?? []) if (text.includes(c)) return true;
  }
  const grams = new Set<string>();
  for (const p of promptTexts) {
    const w = words12(p);
    for (let i = 0; i + 12 <= w.length; i++) grams.add(w.slice(i, i + 12).join(" "));
  }
  if (!grams.size) return false;
  const w = words12(text);
  for (let i = 0; i + 12 <= w.length; i++) if (grams.has(w.slice(i, i + 12).join(" "))) return true;
  return false;
}

function stripRe(subject: string): string {
  return subject.replace(/^\s*((re|aw|sv|fw|fwd)\s*:\s*)+/i, "").trim();
}

function isAsk(text: string): boolean {
  return /\?\s*["')\]]*\s*$/.test(text.trim()) || ASK_PHRASE.test(text);
}

// ---- the check ------------------------------------------------------------------------------

export function draftBodyText(d: Pick<DraftDocLike, "greeting" | "sentences" | "signoff">): string {
  return [d.greeting, ...d.sentences.map((s) => s.text), d.signoff].join(" ");
}

export function checkDraft(d: DraftDocLike, ctx: RuleContext): RuleResult {
  const problems: Problem[] = [];
  const add = (code: ProblemCode, message: string, sentence?: number) => {
    if (!problems.some((p) => p.code === code && p.sentence === sentence)) problems.push(sentence === undefined ? { code, message } : { code, message, sentence });
  };
  const email = (d.channel ?? "email") === "email";
  const stepNo = d.stepNo ?? 1;
  const wordCount = countWords(draftBodyText(d));
  const parts: Array<{ text: string; sentence?: number }> = [
    { text: d.greeting ?? "" },
    ...d.sentences.map((s, i) => ({ text: s.text ?? "", sentence: i })),
    { text: d.signoff ?? "" },
  ];

  // Length (graphemes-aware words, footer excluded).
  if (email) {
    const lim = wordLimitFor(stepNo);
    if (wordCount > lim.max) add("too_long", `${wordCount} words; the limit is ${lim.max}.`);
    if (wordCount < lim.min) add("too_short", `${wordCount} words; a first email needs at least ${lim.min}.`);
  }

  // One ask.
  const asks = d.sentences.filter((s) => isAsk(s.text ?? "")).length;
  if (asks > 1) add("two_asks", `${asks} asks; keep one ask.`);

  // Per-text checks.
  const evidence = new Set((ctx.evidenceUrls ?? []).map(normUrl));
  const booking = normUrl(ctx.bookingUrl ?? "");
  for (const { text, sentence } of parts) {
    if (INVENTED_CONNECTION.some((r) => r.test(text))) add("invented_connection", "Mentions a connection that is not in the evidence.", sentence);
    if (BANNED.some((r) => r.test(text))) add("banned_line", "Uses a line that reads as pushy or generic.", sentence);
    if (hasTrackingMarkup(text)) add("tracking", "Contains an image or tracking markup.", sentence);
    else if (/<\/?[a-zA-Z][^>]*>/.test(text)) add("html_markup", "Contains HTML markup.", sentence);
    if (hasHiddenCharacters(text)) add("hidden_characters", "Contains hidden characters.", sentence);
    for (const m of text.match(URL_RE) ?? []) {
      const raw = cleanUrl(m);
      if (isTrackedLink(raw)) add("tracking", "Contains a rewritten or tracked link.", sentence);
      const p = hostOf(raw);
      const n = normUrl(raw);
      const allowed = !!p && ((ctx.ownDomain && onDomain(p.host, ctx.ownDomain)) || (booking && (n === booking || n.startsWith(booking + "/") || n.startsWith(booking + "?"))) || evidence.has(n));
      if (!allowed) add("link_not_allowed", `Link not allowed: ${raw}`, sentence);
    }
    for (const m of text.match(EMAIL_RE) ?? []) {
      const host = m.split("@")[1]?.toLowerCase() ?? "";
      if (!(ctx.ownDomain && onDomain(host, ctx.ownDomain))) add("address_not_allowed", `Address not allowed: ${m}`, sentence);
    }
    if ((text.match(PHONE_RE) ?? []).some((m) => (m.match(/\d/g) ?? []).length >= 7)) add("address_not_allowed", "Contains a phone number.", sentence);
    if (promptLeak(text, ctx.promptTexts ?? [])) add("prompt_leak", "Contains text from the system prompt or rubric.", sentence);
    TIME_RE.lastIndex = 0;
    if (TIME_RE.test(text) && !ZONE_RE.test(text)) add("bare_time", "Names a time without the recipient's time zone.", sentence);
    TIME_RE.lastIndex = 0;
  }
  if (promptLeak(draftBodyText(d), ctx.promptTexts ?? [])) add("prompt_leak", "Contains text from the system prompt or rubric.");

  // Subject (email only): present, one line, stable across the sequence.
  if (email) {
    const subject = d.subject ?? "";
    if (!subject.trim()) add("subject_missing", "The email has no subject.");
    if (/[\r\n\u0000-\u001f]/.test(subject)) add("subject_invalid", "The subject has a line break or control character.");
    if (ctx.firstSubject !== undefined) {
      const first = stripRe(ctx.firstSubject);
      const want = stepNo > 1 ? `Re: ${first}` : first;
      if (subject.trim() !== want) add("subject_changed", `The subject must stay "${want}".`);
    } else if (stepNo > 1 && !/^\s*re\s*:/i.test(subject)) {
      add("subject_changed", 'A follow-up keeps "Re: " and the first subject.');
    }
  }

  // Footer (GC-F1): placeholder never; all five parts; equal to the rendered block when known.
  if (d.preview) add("placeholder_footer", "A preview can never be queued.");
  if (email) {
    const footer = d.footer ?? "";
    if (!footer.trim()) add("footer_missing", "The footer is missing.");
    else if (isPlaceholderFooter(footer)) add("placeholder_footer", "The footer is the setup placeholder.");
    else {
      const f = footerParts(footer);
      if (!f.senderIdentity) add("footer_identity_missing", "The footer lacks the sender's name and company.");
      if (!f.postalAddress) add("footer_address_missing", "The footer lacks the postal address.");
      if (!f.optOutLine) add("footer_optout_missing", "The footer lacks the plain opt-out line.");
      if (!f.unsubscribeLink) add("footer_unsubscribe_missing", "The footer lacks the unsubscribe link.");
      if (!f.privacyLink) add("footer_privacy_missing", "The footer lacks the privacy notice link.");
      if (ctx.expectedFooter !== undefined && footer.trim() !== ctx.expectedFooter.trim()) add("footer_altered", "The footer differs from the one set up.");
    }
  }

  // Claims (F-S3-03, GC-F4, AI-38, AI-41) and proof permission.
  for (const p of claimProblems(d, { proof: ctx.proof, acknowledged: ctx.acknowledged ?? [], nowMs: ctx.nowMs })) {
    const msg = {
      unverified_fact: "A fact has no verified source (Unverified).",
      excerpt_not_found: "A cited excerpt was not found on its source page.",
      card_flagged_wrong: "Cites evidence marked Wrong.",
      stale_recent_wording: 'Calls stale evidence "recent".',
    }[p.reason];
    add(p.reason, msg, p.sentence);
  }
  const cardIds = new Set(d.cards.map((c) => c.id));
  const proofById = new Map((ctx.proof ?? []).map((p) => [p.id, p]));
  d.sentences.forEach((s, i) => {
    for (const id of s.claim_ids ?? []) {
      if (!cardIds.has(id) && !proofById.has(id)) add("unknown_claim", `Cites an unknown source "${id}".`, i);
      const p = proofById.get(id);
      if (p && p.permission !== "named" && p.permission !== "anonymized") add("proof_above_permission", "Uses proof the customer has not cleared for outreach.", i);
    }
    for (const p of ctx.proof ?? []) {
      if (p.permission !== "named" && p.customer && s.text.toLowerCase().includes(p.customer.toLowerCase())) {
        add("proof_above_permission", `Names ${p.customer}, who only allows ${p.permission} use.`, i);
      }
    }
  });

  return { ok: problems.length === 0, problems, wordCount };
}
