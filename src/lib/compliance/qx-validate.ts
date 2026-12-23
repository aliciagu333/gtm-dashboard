/**
 * QX output validation (AGENTS §1 QXOutput, D160, D161, AI-09, AI-40). The model's reply is data
 * too: code accepts it only when it is exactly the QXOutput shape, every fact's field is in the
 * field set for the input kind, every value is plain text of 200 characters or fewer, no value or
 * quote carries a URL or markup, and every quote passes BP-03b's quote checker against the text
 * QX read. URLs may appear only in `url` (set by code from the input, never by the model) and in
 * `followable_urls` (http(s), present in the input, never LinkedIn, at most 5).
 */
import { QX_FIELD_SETS, type QxFact, type QxInput, type QxOutput } from "../contracts/qx";
import { checkQuote } from "./quote-checker";
import { isBlockedUrl } from "../research/denylist";

export const MAX_VALUE_CHARS = 200;
export const MAX_FOLLOWABLE = 5;

const OUTPUT_KEYS = ["url", "published_at", "company_domain", "source_type", "facts", "injection_suspected", "followable_urls"];
const FACT_KEYS = ["field", "value", "quote"];
const URL_OR_MARKUP = /(https?:\/\/|\bwww\.|\]\(|<\/?[a-z][^>]*>|<!--|!\[|\b(javascript|mailto|data|file|ftp):|\b[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/\S)/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i;

/** True when a string carries a URL (scheme, www. or host/path), a markdown link or image, or an HTML tag or comment. */
export function hasUrlOrMarkup(s: string): boolean {
  // NFKC first, so full-width look-alikes of "https://" are caught too.
  return URL_OR_MARKUP.test(s.normalize("NFKC"));
}

/** The model's JSON object (bare, fenced, or inside text), or null. */
export function parseModelJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v: unknown = JSON.parse(t.slice(start, end + 1));
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The followable URLs code keeps: http(s), in the input text, not LinkedIn, deduped, at most 5. */
export function followableUrls(candidates: unknown, inputText: string): string[] {
  if (!Array.isArray(candidates)) return [];
  const out: string[] = [];
  for (const c of candidates) {
    if (typeof c !== "string" || out.includes(c)) continue;
    if (!/^https?:\/\//i.test(c) || isBlockedUrl(c) || !inputText.includes(c)) continue;
    out.push(c);
    if (out.length === MAX_FOLLOWABLE) break;
  }
  return out;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const nullOrString = (v: unknown): v is string | null => v === null || typeof v === "string";

function factViolations(kind: QxInput["kind"], f: unknown, snapshot: { text: string; mediaType: string }, i: number): string[] {
  if (!isPlainObject(f)) return [`fact ${i} is not an object (AI-09)`];
  const v: string[] = [];
  const extra = Object.keys(f).filter((k) => !FACT_KEYS.includes(k));
  if (extra.length) v.push(`fact ${i} has extra keys ${extra.join(", ")} (AI-09)`);
  const { field, value, quote } = f;
  if (typeof field !== "string" || typeof value !== "string" || typeof quote !== "string") return [...v, `fact ${i} needs string field, value and quote (AI-09)`];
  if (!QX_FIELD_SETS[kind].includes(field)) v.push(`field ${field} is not in the ${kind} field set (D161)`);
  if (value.trim() === "") v.push(`fact ${i} has an empty value`);
  if (value.length > MAX_VALUE_CHARS) v.push(`value of ${field} is over ${MAX_VALUE_CHARS} characters`);
  if (hasUrlOrMarkup(value) || hasUrlOrMarkup(quote)) v.push(`URL or markup in ${field} (D160)`);
  else {
    const q = checkQuote({ quote, snapshot: snapshot.text, mediaType: snapshot.mediaType });
    if (!q.ok) v.push(`quote for ${field}: ${q.reason}`);
  }
  return v;
}

/**
 * Drops facts whose quote is not found on the page (or is outside the length bounds), so one weak
 * quote does not lose a whole page (D268, company_profile only). Everything else is left for
 * validateQxReply to reject, so every fact that comes back still has a verified quote.
 */
export function dropUnquotedFacts(
  kind: QxInput["kind"],
  reply: Record<string, unknown> | null,
  snapshot: { text: string; mediaType: string },
): Record<string, unknown> | null {
  if (!reply || !Array.isArray(reply.facts)) return reply;
  const facts = reply.facts.filter((f: unknown) => {
    if (!isPlainObject(f) || typeof f.quote !== "string" || hasUrlOrMarkup(f.quote)) return true;
    // Anything else wrong with the fact must still reach validateQxReply and reject the reply.
    if (Object.keys(f).some((k) => !FACT_KEYS.includes(k)) || !QX_FIELD_SETS[kind].includes(String(f.field))) return true;
    return checkQuote({ quote: f.quote, snapshot: snapshot.text, mediaType: snapshot.mediaType }).ok;
  });
  return { ...reply, facts };
}

/** Validate the model's reply for this input against the text QX read. */
export function validateQxReply(
  input: QxInput,
  snapshot: { text: string; mediaType: string },
  reply: unknown,
): { ok: true; output: QxOutput } | { ok: false; violations: string[] } {
  if (!isPlainObject(reply)) return { ok: false, violations: ["the reply is not a JSON object"] };
  const v: string[] = [];
  const keys = Object.keys(reply);
  const extra = keys.filter((k) => !OUTPUT_KEYS.includes(k));
  const missing = OUTPUT_KEYS.filter((k) => !keys.includes(k));
  if (extra.length) v.push(`extra keys ${extra.join(", ")} (AI-09)`);
  if (missing.length) v.push(`missing keys ${missing.join(", ")}`);
  const r = reply;
  if (r.source_type !== input.kind) v.push(`source_type is not ${input.kind}`);
  if (!nullOrString(r.published_at) || (typeof r.published_at === "string" && !ISO_DATE.test(r.published_at))) v.push("published_at is not a date or null");
  if (!nullOrString(r.company_domain) || (typeof r.company_domain === "string" && !DOMAIN.test(r.company_domain))) v.push("company_domain is not a domain or null");
  if (typeof r.injection_suspected !== "boolean") v.push("injection_suspected is not true or false");
  if (!Array.isArray(r.followable_urls)) v.push("followable_urls is not a list");
  if (!Array.isArray(r.facts)) v.push("facts is not a list");
  else r.facts.forEach((f, i) => v.push(...factViolations(input.kind, f, snapshot, i)));
  if (v.length) return { ok: false, violations: v };
  return {
    ok: true,
    output: {
      url: input.url,
      published_at: r.published_at as string | null,
      company_domain: r.company_domain as string | null,
      source_type: input.kind,
      facts: (r.facts as QxFact[]).map((f) => ({ field: f.field, value: f.value, quote: f.quote })),
      injection_suspected: r.injection_suspected as boolean,
      followable_urls: followableUrls(r.followable_urls, snapshot.text),
    },
  };
}
