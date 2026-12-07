/**
 * Untrusted names (company and person names scraped or typed): UI-62, UI-93.
 *
 * - displayName: NFC-normalized, zero-width and bidi control characters removed, trimmed. ZWJ
 *   (U+200D, emoji sequences) and ZWNJ (U+200C, e.g. Persian) carry meaning and are kept.
 * - nameKey: the comparison / dedup key ("Acme" and "Acme<ZWSP>" match; case-insensitive).
 * - isolate / personCompanyLine: direction isolation (FSI ... PDI) for plain-text lines, so a
 *   right-to-left name cannot reorder the text around it.
 * - compareNames: a predictable, total, locale-aware order (numeric, accent- and
 *   case-insensitive; ties broken by the raw string).
 */

/** ZWSP, LRM, RLM, ALM, LRE..RLO, WJ, invisible operators, LRI..PDI, BOM / ZWNBSP. */
const CONTROLS = /[​‎‏؜‪-‮⁠-⁤⁦-⁩﻿]/g;

const FSI = "⁨";
const PDI = "⁩";

export function displayName(raw: string): string {
  return raw.normalize("NFC").replace(CONTROLS, "").trim();
}

export function nameKey(raw: string): string {
  return displayName(raw).toLowerCase();
}

export function isolate(s: string): string {
  return `${FSI}${displayName(s)}${PDI}`;
}

export function personCompanyLine(name: string, company: string): string {
  return `${isolate(name)} · ${isolate(company)}`;
}

const collators = new Map<string, Intl.Collator>();

function collator(locale: string): Intl.Collator {
  let c = collators.get(locale);
  if (!c) {
    c = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
    collators.set(locale, c);
  }
  return c;
}

export function compareNames(a: string, b: string, locale = "en"): number {
  const byCollator = collator(locale).compare(displayName(a), displayName(b));
  if (byCollator !== 0) return byCollator;
  return a < b ? -1 : a > b ? 1 : 0;
}
