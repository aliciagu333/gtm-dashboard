/**
 * Setup step 2 "Your company" (F-S1-04, SCREENS_SPEC §2): the founder's plain-words description
 * of what they sell, saved on workspaces.product_profile (D167). Pure helpers: the text path's
 * split of about 3 sentences into the three answers, and the checks a confirmed profile passes.
 */

export type OfferingKind = "product" | "services";

/** The three answers plus the offering kind, as the founder confirms them. */
export interface ProfileFields {
  product: string;
  customer: string;
  value: string;
  offering_kind: OfferingKind;
}

/** Where the draft came from: the founder's website, or their own words. */
export type ProfileSource = { kind: "url"; url: string } | { kind: "text"; text: string };

export interface Founder {
  name: string;
  role: string;
  /** Short facts found about them, each from a page we read. */
  background: string[];
}

export type ResearchPageKind = "own_site" | "founder_site" | "interview" | "article";

export interface ResearchPage {
  url: string;
  title: string;
  kind: ResearchPageKind;
  /** False for a page we found but could not read (a video, for example). */
  read: boolean;
}

export interface CompanyResearch {
  /** False when the founder's own site could not be read and other pages were used instead. */
  siteRead: boolean;
  founders: Founder[];
  pages: ResearchPage[];
  facts: { field: string; value: string; url: string }[];
}

/** workspaces.product_profile. `rev` counts saves; `confirmed_at` is null while it is a draft. */
export interface ProductProfile extends ProfileFields {
  source: ProfileSource | null;
  /** What setup found about the company on the public web; absent when the founder wrote it. */
  research?: CompanyResearch;
  rev: number;
  confirmed_at: string | null;
}

export type AnswerField = "product" | "customer" | "value";

export const FIELD_MAX = 500;
export const TEXT_MAX = 1500;
export const TEXT_EMPTY_MESSAGE = "Add a sentence about what you sell";

export const FIELD_MESSAGES: Record<AnswerField, string> = {
  product: "Add what you sell",
  customer: "Add who buys it",
  value: "Add why they buy it",
};
export const TOO_LONG_MESSAGE = `Keep it under ${FIELD_MAX} characters`;

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Splits the founder's text into what you sell, who buys it and why; missing answers stay empty. */
export function draftFromText(text: string): { ok: true; fields: ProfileFields } | { ok: false; message: string } {
  const clean = squash(text ?? "");
  if (!clean) return { ok: false, message: TEXT_EMPTY_MESSAGE };
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  return {
    ok: true,
    fields: {
      product: sentences[0] ?? "",
      customer: sentences[1] ?? "",
      value: sentences.slice(2).join(" "),
      offering_kind: "product",
    },
  };
}

/** Trims every answer; the offering kind falls back to "product" when it is not a known kind. */
export function normaliseFields(f: ProfileFields): ProfileFields {
  return {
    product: squash(f.product ?? ""),
    customer: squash(f.customer ?? ""),
    value: squash(f.value ?? ""),
    offering_kind: f.offering_kind === "services" ? "services" : "product",
  };
}

/** The field messages for a profile about to be confirmed; empty when it can be confirmed. */
export function fieldErrors(f: ProfileFields): Partial<Record<AnswerField, string>> {
  const n = normaliseFields(f);
  const errors: Partial<Record<AnswerField, string>> = {};
  for (const k of ["product", "customer", "value"] as const) {
    if (!n[k]) errors[k] = FIELD_MESSAGES[k];
    else if (n[k].length > FIELD_MAX) errors[k] = TOO_LONG_MESSAGE;
  }
  return errors;
}

export function sameFields(a: ProfileFields, b: ProfileFields): boolean {
  const x = normaliseFields(a);
  const y = normaliseFields(b);
  return x.product === y.product && x.customer === y.customer && x.value === y.value && x.offering_kind === y.offering_kind;
}
