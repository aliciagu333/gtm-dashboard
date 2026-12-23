// Contract CT-1/qx (D184): the quarantined extractor (agent 0) that BP-03c builds at
// src/lib/compliance/qx.ts. BP-04a (setup profiler), BP-05a (researcher, verifier), BP-06,
// BP-15 (reply triage), BP-17 (outcome prefill) and BP-30 send untrusted text only through
// this interface. The field sets are AGENTS §1 "QX field sets (D161)" as data: BP-03c imports
// QX_FIELD_SETS from here and must not define its own copy (dup-exports check).

/** DATA_MODEL §2 source_kind. founder_input and crm_import are trusted and skip QX. */
export type SourceKind =
  | "web_page"
  | "registry"
  | "filing"
  | "job_board"
  | "github"
  | "press"
  | "founder_input"
  | "crm_import";

/** What QX reads: every untrusted source kind, plus a reply, meeting notes and the founder's own company (input kinds only, never a source row; meeting_notes BP-17, D522; company_profile D268). */
export type QxInputKind = Exclude<SourceKind, "founder_input" | "crm_import"> | "reply" | "meeting_notes" | "company_profile";

/** AGENTS §1 "QX field sets (D161)": the only `field` names allowed for each input kind. */
export const QX_FIELD_SETS: Readonly<Record<QxInputKind, readonly string[]>> = {
  // BP-06 (agent 6, D161 follow-up): people facts on team pages and press, for the contact finder.
  press: ["event_type", "event_date", "amount_text", "product_name", "counterparty_company", "person_name", "person_title", "person_email"],
  job_board: ["job_title", "team", "location", "posted_date", "tools_named", "problem_named"],
  filing: ["issuer_name", "filing_date", "amount_sold_text", "offering_total_text", "industry_group", "date_of_first_sale"],
  registry: ["company_name", "registry_number", "incorporation_date", "company_status", "industry_code", "registered_region"],
  github: ["org_name", "repo_name", "repo_description", "primary_language", "release_tag", "release_date", "topic"],
  web_page: [
    "company_name",
    "product_name",
    "product_category",
    "change_title",
    "change_date",
    "integration_named",
    "pricing_note",
    "customer_named",
    "person_name",
    "person_title",
    "person_email",
  ],
  reply: ["asks_to_stop", "mentions_date", "names_referral_role", "says_out_of_office"],
  meeting_notes: ["stage_reached", "next_step", "next_step_date", "objection", "problem_with_cost", "second_stakeholder", "budget_range", "timeline", "commitment"],
  // Setup step 2 (D268): pages about the founder's own company, never a prospect's.
  company_profile: [
    "company_name",
    "what_it_does",
    "product_name",
    "product_category",
    "customer_type",
    "problem_solved",
    "benefit_claimed",
    "customer_named",
    "pricing_note",
    "milestone",
    "founder",
    "founder_background",
  ],
};

export interface QxFact {
  /** One of QX_FIELD_SETS[source_type]. */
  field: string;
  /** Plain text, 200 characters or fewer, no URL or markup. */
  value: string;
  /** Verbatim from the input, 14 words or fewer, AI-40 minimum, no URL or markup. */
  quote: string;
}

/** AGENTS §1 QXOutput, field names as in the spec. */
export interface QxOutput {
  url: string | null;
  published_at: string | null;
  company_domain: string | null;
  source_type: QxInputKind;
  facts: readonly QxFact[];
  /** Model flag OR the code detector (D160, AI-35). */
  injection_suspected: boolean;
  /** At most 5; each http(s), present in the input text, never LinkedIn (D160). */
  followable_urls: readonly string[];
}

export interface QxInput {
  kind: QxInputKind;
  /** The untrusted text: a stored snapshot, or a reply body. */
  text: string;
  mediaType: "text/plain" | "text/html";
  /** The page URL, or null for a reply. */
  url: string | null;
}

/** Why no output: a rejected output is retried once, then the page is "couldn't read" (AGENTS §2 row 0). */
export type QxFailure = "couldnt_read";

/** `callError` (D268): Claude itself could not run (no credit, a refused key, busy, the daily limit); it says nothing about the page. */
export type QxResult = { ok: true; output: QxOutput } | { ok: false; reason: QxFailure; callError?: string };

export interface Quarantine {
  extract(input: QxInput): Promise<QxResult>;
}
