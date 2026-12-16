/**
 * BP-09 forced pause (F-S3-15, D410): the items the Owner must look at before Approve is enabled.
 * Pure: the database facts are read by facts.ts.
 */
export const UNUSUAL_LABELS = {
  new_segment: "First account in this segment",
  new_claim_type: "A kind of fact not used before",
  c_level_first_touch: "First email to a C-level person",
  eu_uk_ca_recipient: "Recipient in the EU, UK or Canada",
  money_claim: "Mentions a price or money",
  inbound_influenced: "Shaped by something they sent",
  new_sending_domain: "First email from this sending domain",
} as const;

export type UnusualReason = keyof typeof UNUSUAL_LABELS;

export interface UnusualFacts {
  segmentNew: boolean;
  /** Claim fields the drafts use. */
  claimFields: string[];
  /** Claim fields already used in approved drafts. */
  knownClaimFields: string[];
  recipientTitle: string | null;
  firstTouch: boolean;
  /** A country code (DE, GB, CA …) or a region bucket (eu, uk, ca, us …). */
  recipientRegion: string | null;
  bodies: string[];
  inboundInfluenced: boolean;
  mailboxDomainHasSent: boolean;
}

const C_LEVEL = /\b(?:C[EFTOIRMP]O|CISO|CHRO|Chief\b)/;
// EU member states (ISO 3166-1 alpha-2) plus the region buckets people.region uses.
const EU = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "EL", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "EU"]);
const UK_CA = new Set(["GB", "UK", "CA"]);
const MONEY = /[$€£¥]\s?\d|\d\s?(?:usd|eur|gbp|dollars?|euros?|pounds?)\b|\bpric(?:e|es|ed|ing)\b|\b(?:discount|per month|a month|\/mo)\b/i;

export function isCLevel(title: string | null): boolean {
  return !!title && C_LEVEL.test(title);
}

export function isEuUkCa(region: string | null): boolean {
  if (!region) return false;
  const r = region.trim().toUpperCase();
  return EU.has(r) || UK_CA.has(r);
}

export function mentionsMoney(text: string): boolean {
  return MONEY.test(text);
}

export function unusualReasons(f: UnusualFacts): UnusualReason[] {
  const out: UnusualReason[] = [];
  if (f.segmentNew) out.push("new_segment");
  const known = new Set(f.knownClaimFields);
  if (f.claimFields.some((c) => !known.has(c))) out.push("new_claim_type");
  if (f.firstTouch && isCLevel(f.recipientTitle)) out.push("c_level_first_touch");
  if (isEuUkCa(f.recipientRegion)) out.push("eu_uk_ca_recipient");
  if (f.bodies.some(mentionsMoney)) out.push("money_claim");
  if (f.inboundInfluenced) out.push("inbound_influenced");
  if (!f.mailboxDomainHasSent) out.push("new_sending_domain");
  return out;
}
