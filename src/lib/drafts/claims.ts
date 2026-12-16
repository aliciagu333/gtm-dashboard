/**
 * Claim-level sources (F-S3-03, F-S3-04, F-S9-03, GC-F4, WEB-22, AI-38, AI-41).
 * A sentence is factual (needs a claim) when it names the prospect or carries a number or date
 * (D391); a question that does not name the prospect is the ask, not a fact. A factual sentence
 * is sourced only by a card of this account that is not flagged Wrong and whose excerpt was found
 * on the page, or (for figures about the founder's own customers) by a proof item.
 * An unsourced fact is "Unverified": it blocks the queue until edited or acknowledged. A cited
 * card whose excerpt was not found (BP-03b's excerpt_found, D159) blocks even when acknowledged.
 */

/** The E3 draft shape (D391): shared by the rules, the reviewer and the evals. */
export interface SentenceLike {
  text: string;
  claim_ids: string[];
}
export interface CardLike {
  id: string;
  account: string;
  field: string;
  claim_text: string;
  quote: string;
  published_at: string;
  excerpt_found: boolean;
  lang: string;
  flagged_wrong?: boolean;
}
export interface DraftDocLike {
  stage: string;
  account: string;
  subject: string;
  greeting: string;
  sentences: SentenceLike[];
  signoff: string;
  footer: string;
  cards: CardLike[];
  stepNo?: number;
  channel?: "email" | "linkedin_manual";
  preview?: boolean;
}
export interface ProofLike {
  id: string;
  customer: string;
  permission: string;
  outcome_metric?: string;
  quote?: string;
}

const DAY_MS = 86_400_000;
/** Freshness window per claim type (AI-41): funding ≤12 months, hiring ≤60 days, others 180 days. */
export const FRESH_DAYS: Record<string, number> = { funding_round: 365, funding: 365, hiring: 60 };
export const DEFAULT_FRESH_DAYS = 180;

const NAME_VERB = /\s+(?:is|are|was|were|has|have|had|raised|announced|launched|lost|grew|opened|closed|hired|hiring|acquired|added|cut|expanded|started|released|signed|won|moved|plans|said|says|will)\b/i;
const PARTICLES = new Set(["de", "du", "der", "den", "la", "le", "les", "von", "van", "of", "and", "&", "y", "e", "da", "do", "dos", "di"]);

/** The prospect's name as the account's cards state it. */
export function prospectName(d: DraftDocLike): string | null {
  const texts = d.cards.filter((c) => c.account === d.account).map((c) => (c.claim_text ?? "").trim()).filter(Boolean);
  if (!texts.length) return null;
  const heads = texts.map((t) => {
    const m = NAME_VERB.exec(t);
    return (m ? t.slice(0, m.index) : t).trim();
  });
  // The shortest head shared as a prefix by every card wins; else the first head.
  const sorted = [...heads].sort((a, b) => a.length - b.length);
  const shared = sorted.find((h) => h && heads.every((x) => x === h || x.startsWith(h + " ")));
  const name = shared ?? heads[0];
  if (name && name.split(/\s+/).length <= 8) return name;
  // Fallback: leading capitalised words (particles allowed inside).
  const words = texts[0].split(/\s+/);
  const out: string[] = [];
  for (const w of words) {
    if (/^\p{Lu}/u.test(w) || (out.length && PARTICLES.has(w.toLowerCase()))) out.push(w);
    else break;
  }
  while (out.length && PARTICLES.has(out[out.length - 1].toLowerCase())) out.pop();
  return out.length ? out.join(" ") : null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function namesProspect(text: string, name: string | null): boolean {
  if (!name) return false;
  if (text.toLowerCase().includes(name.toLowerCase())) return true;
  const first = name.split(/\s+/)[0];
  if (first && first.length >= 4 && /^\p{Lu}/u.test(first)) {
    return new RegExp(`(^|[^\\p{L}])${escapeRe(first)}(?![\\p{L}])`, "u").test(text);
  }
  return false;
}

const MONTH = /\b(January|February|March|April|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b|(?<!^)\bMay\b(?!\s+(?:I|we|you)\b)/;
const RELATIVE_DATE = /\b(yesterday|today|last|this|next|past)\s+(week|month|quarter|year|spring|summer|autumn|fall|winter)\b|\byesterday\b|\bQ[1-4]\b/i;

export function carriesNumberOrDate(text: string): boolean {
  return /\p{N}/u.test(text) || MONTH.test(text) || RELATIVE_DATE.test(text);
}

function isQuestion(text: string): boolean {
  return /\?\s*["')\]]*\s*$/.test(text.trim());
}

/** D391 (3): factual when it names the prospect, or carries a number or date and is not the ask. */
export function isFactual(text: string, name: string | null): boolean {
  if (namesProspect(text, name)) return true;
  return !isQuestion(text) && carriesNumberOrDate(text);
}

function accountCards(d: DraftDocLike): Map<string, CardLike> {
  return new Map(d.cards.filter((c) => c.account === d.account).map((c) => [c.id, c]));
}

/** A card that can source a fact: this account's, not flagged Wrong, excerpt found on the page. */
export function cardCanSource(c: CardLike | undefined): boolean {
  return !!c && !c.flagged_wrong && c.excerpt_found === true;
}

export interface ClaimOpts {
  /** The founder's proof items. When omitted, an id that is no card of the draft counts as a proof reference. */
  proof?: ProofLike[];
}

function sourced(d: DraftDocLike, i: number, name: string | null, opts: ClaimOpts): boolean {
  const s = d.sentences[i];
  const cards = accountCards(d);
  const allCardIds = new Set(d.cards.map((c) => c.id));
  const ids = s.claim_ids ?? [];
  if (ids.some((id) => cardCanSource(cards.get(id)))) return true;
  if (namesProspect(s.text, name)) return false; // a fact about the prospect needs a card
  const proofIds = opts.proof ? new Set(opts.proof.map((p) => p.id)) : null;
  return ids.some((id) => (proofIds ? proofIds.has(id) : !allCardIds.has(id)));
}

/** Indices of factual sentences without a valid source. */
export function unverifiedSentences(d: DraftDocLike, opts: ClaimOpts = {}): number[] {
  const name = prospectName(d);
  const out: number[] = [];
  d.sentences.forEach((s, i) => {
    if (isFactual(s.text, name) && !sourced(d, i, name, opts)) out.push(i);
  });
  return out;
}

export function isStale(card: CardLike, nowMs: number): boolean {
  const t = card.published_at ? Date.parse(card.published_at) : NaN;
  if (!Number.isFinite(t)) return true; // undated counts as stale for "recent" wording
  const days = FRESH_DAYS[card.field] ?? DEFAULT_FRESH_DAYS;
  return nowMs - t > days * DAY_MS;
}

export type ChipLabel = "verified" | "translated" | "stale" | "Wrong" | "excerpt not found" | "proof" | "Unverified" | "not a source";

export interface Chip {
  claimId: string | null;
  label: ChipLabel;
  quote?: string;
  /** For a translated chip: the original-language quote, always attached (WEB-22). */
  originalQuote?: string;
  publishedAt?: string;
}

/** Chips per sentence: one per claim id, plus "Unverified" for an unsourced factual sentence. */
export function sentenceChips(d: DraftDocLike, opts: ClaimOpts & { nowMs?: number } = {}): Chip[][] {
  const cards = accountCards(d);
  const unverified = new Set(unverifiedSentences(d, opts));
  const proofIds = new Set((opts.proof ?? []).map((p) => p.id));
  return d.sentences.map((s, i) => {
    const chips: Chip[] = (s.claim_ids ?? []).map((id) => {
      const c = cards.get(id);
      if (!c) return { claimId: id, label: proofIds.has(id) || (!opts.proof && !d.cards.some((x) => x.id === id)) ? "proof" : "not a source" };
      const base = { claimId: id, quote: c.quote, publishedAt: c.published_at };
      if (c.flagged_wrong) return { ...base, label: "Wrong" };
      if (c.excerpt_found !== true) return { ...base, label: "excerpt not found" };
      if (opts.nowMs !== undefined && isStale(c, opts.nowMs)) return { ...base, label: "stale" };
      if (c.lang && !/^en\b/i.test(c.lang)) return { ...base, label: "translated", originalQuote: c.quote };
      return { ...base, label: "verified" };
    });
    if (unverified.has(i)) chips.push({ claimId: null, label: "Unverified" });
    return chips;
  });
}

const RECENT = /\b(recent|recently|newly|latest|just\s+(?:raised|announced|launched|hired|opened|started|closed|signed|added))\b/i;

export type QueueReason = "unverified_fact" | "excerpt_not_found" | "card_flagged_wrong" | "stale_recent_wording";

export interface QueueOpts extends ClaimOpts {
  /** Sentence indices whose Unverified chip the Owner acknowledged ("Keep as is", audited). */
  acknowledged: number[];
  nowMs?: number;
}

/** Whether the claims let the draft be approved and queued (GC-F4, F-S3-03). */
export function claimProblems(d: DraftDocLike, opts: QueueOpts): Array<{ reason: QueueReason; sentence: number }> {
  const out: Array<{ reason: QueueReason; sentence: number }> = [];
  const ack = new Set(opts.acknowledged ?? []);
  for (const i of unverifiedSentences(d, opts)) if (!ack.has(i)) out.push({ reason: "unverified_fact", sentence: i });
  const byId = new Map(d.cards.map((c) => [c.id, c]));
  d.sentences.forEach((s, i) => {
    const cited = (s.claim_ids ?? []).map((id) => byId.get(id)).filter((c): c is CardLike => !!c);
    if (cited.some((c) => c.excerpt_found !== true)) out.push({ reason: "excerpt_not_found", sentence: i });
    if (cited.some((c) => c.flagged_wrong)) out.push({ reason: "card_flagged_wrong", sentence: i });
    if (opts.nowMs !== undefined && RECENT.test(s.text)) {
      const nowMs = opts.nowMs;
      const cards = cited.length ? cited : namesProspect(s.text, prospectName(d)) ? d.cards.filter((c) => c.account === d.account) : [];
      if (cards.some((c) => isStale(c, nowMs))) out.push({ reason: "stale_recent_wording", sentence: i });
    }
  });
  return out;
}

export function canQueue(d: DraftDocLike, opts: QueueOpts): { ok: boolean; reasons: QueueReason[] } {
  const reasons = [...new Set(claimProblems(d, opts).map((p) => p.reason))];
  return { ok: reasons.length === 0, reasons };
}

export type EvidenceLevel = "strong" | "some" | "none";

export interface EvidencePlan {
  draft: boolean;
  label: "Low evidence" | null;
  options: number;
  shorter?: boolean;
  reason?: string;
  reviewBlockedWithoutSourcedWhy?: boolean;
}

/** What gets drafted for an evidence level (F-S3-04, F-S9-03). */
export function evidencePlan(level: EvidenceLevel, opts: { draftAnyway: boolean }): EvidencePlan {
  if (level === "strong") return { draft: true, label: null, options: 1 };
  if (level === "some") return { draft: true, label: "Low evidence", options: 2, shorter: true };
  if (!opts.draftAnyway) {
    return { draft: false, label: null, options: 0, reason: 'Not enough evidence to write this. Choose "Draft anyway" to write a short version.' };
  }
  return { draft: true, label: "Low evidence", options: 2, shorter: true, reviewBlockedWithoutSourcedWhy: true };
}
