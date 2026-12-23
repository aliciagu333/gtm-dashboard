// Contract CT-1/research (D184): the shape of the research client BP-03b builds at
// src/lib/research/client.ts (createResearchClient). Later prompts (BP-03c, BP-04a, BP-05a,
// BP-06, BP-25) build against this type before BP-03b merges; BP-03b's real client must
// satisfy it (tests/unit/contracts/research.real.test.ts, added in BP-03b's tests-first commit).
// Names follow the BP-03b tests-first files (tests-ahead/bp-03b) and DATA_MODEL §3b (D158, D159).
// Types only: no behaviour lives here.

/** sources.outcome (D159): what a fetch could read. Anything but "ok" is "couldn't read". */
export type PageOutcome = "ok" | "js_required" | "blocked" | "partial" | "not_found" | "unreadable";

/** sources.provenance (D159): why the client was allowed to fetch a URL. */
export type FetchProvenance = "user" | "search" | "qx_followable" | "founder_input";

/** Why a call was refused before it reached the network (BP-03b tests; BP-03d RefusalCode). */
export type ResearchRefusal =
  | "linkedin"
  | "not_in_provenance"
  | "host_limit"
  | "cost_cap"
  | "discovery_paused"
  | "spend_paused";

export interface SearchHit {
  url: string;
  title: string;
  /** The search result's page_age, when the tool gave one. Never a snippet (WEB-20). */
  pageAge: string | null;
}

export type SearchResult =
  /** `dropped` counts LinkedIn hits removed before anything is stored (AI-44). */
  | { status: "ok"; results: readonly SearchHit[]; dropped: number }
  | { status: "refused"; reason: ResearchRefusal }
  /** The call ran but failed (the API or the search tool returned an error); nothing was found (D310). */
  | { status: "error"; errorCode: string };

/**
 * A fetch either stores one `sources` row (whatever its outcome, so a "couldn't read" page is
 * still logged with its reason) or is refused before any call.
 */
export type FetchResult =
  /** `callError` (D267): Claude itself could not run (no credit, a refused key, busy); it says nothing about the page. */
  | { status: "stored"; sourceId: string; outcome: PageOutcome; callError?: string }
  | { status: "refused"; reason: ResearchRefusal };

export interface SearchOptions {
  /** The web search tool's max_uses for this call (a stage's searchBudget, stage-config). */
  maxUses?: number;
}

/** What consumers call. Web content never instructs: the fetch call's own answer is discarded. */
export interface ResearchClient {
  search(query: string, opts?: SearchOptions): Promise<SearchResult>;
  /** Adds a URL the founder gave (setup step 2, BP-04a) to the provenance set: provenance "user". */
  allowUserUrl(url: string): void;
  /** Adds a link QX returned in `followable_urls` (D160): provenance "qx_followable". */
  allowFollowable?(url: string): void;
  fetch(url: string): Promise<FetchResult>;
}

/** Read model of a stored source, enough for QX (BP-03c) and evidence cards (BP-06): the
 * sources columns BP-03b creates (DATA_MODEL §3b, D159). A small reader over BP-03b's store
 * (src/lib/research/store.ts), added by BP-03b as its part of this contract (D184). */
export interface SourceView {
  id: string;
  url: string;
  host: string;
  provenance: FetchProvenance;
  outcome: PageOutcome;
  outcomeReason: string | null;
  mediaType: string | null;
  snapshotText: string | null;
  fetchedAt: string;
}

export interface SourceReader {
  /** The stored source, or null for an unknown id. */
  get(sourceId: string): Promise<SourceView | null>;
}
