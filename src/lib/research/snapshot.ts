/**
 * Source snapshots (DATA_MODEL §3b, D159; WEB-21, WEB-22, WEB-32): the fetched text is stored
 * once, capped, hashed and tagged with its language, and every later check reads this copy.
 */

/** The most characters of page text a snapshot keeps (WEB-21). */
export const SNAPSHOT_MAX_CHARS = 120_000;

/** Cut text to the cap at a whitespace boundary near the end; report whether it was cut. */
export function capSnapshot(text: string, max: number = SNAPSHOT_MAX_CHARS): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  let cut = text.slice(0, max);
  const lastSpace = cut.search(/\s\S*$/);
  if (lastSpace > max * 0.9) cut = cut.slice(0, lastSpace);
  return { text: cut, truncated: true };
}

/** UTF-8 size in bytes of the text as received. */
export function sizeBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** "sha256-<hex>" of the stored snapshot text. */
export async function contentHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256-${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// Short, very common words per language. A page is tagged with the language whose words it uses
// most, if that lead is clear; otherwise lang is left null (unknown).
const STOPWORDS: Record<string, readonly string[]> = {
  en: ["the", "and", "of", "to", "in", "is", "that", "for", "it", "with", "on", "said", "will", "this", "are", "be"],
  de: ["der", "die", "das", "und", "nicht", "ist", "ein", "eine", "es", "mit", "dass", "wird", "im", "den", "für", "auf"],
  fr: ["le", "la", "les", "et", "des", "est", "une", "que", "pour", "dans", "qui", "sur", "pas", "avec", "du", "au"],
  es: ["el", "los", "las", "y", "que", "es", "una", "para", "por", "con", "del", "se", "lo", "como", "más", "su"],
  nl: ["de", "het", "een", "en", "van", "is", "dat", "niet", "met", "voor", "op", "zijn", "ook", "wordt", "naar", "bij"],
  it: ["il", "di", "che", "e", "la", "per", "una", "sono", "con", "non", "gli", "del", "della", "anche", "più", "nel"],
  pt: ["o", "os", "as", "e", "que", "um", "uma", "para", "com", "não", "por", "do", "da", "mais", "dos", "seu"],
};

/** A best-guess ISO 639-1 language code for page text, or null when unclear. */
export function detectLang(text: string): string | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 8) return null;
  const sample = words.slice(0, 4000);
  const scores = Object.entries(STOPWORDS).map(([lang, list]) => {
    const set = new Set(list);
    return { lang, n: sample.filter((w) => set.has(w)).length };
  });
  scores.sort((a, b) => b.n - a.n);
  const [best, next] = scores;
  if (best.n < 3 || best.n < next.n * 1.5) return null;
  return best.lang;
}
