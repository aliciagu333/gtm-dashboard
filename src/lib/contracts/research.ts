// Contract CT-1/research (D172): the shape of the research client BP-03b builds at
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
  | { status: "ok"; results: readonly SearchHit[] }
  | { status: "refused"; reason: ResearchRefusal };

/**
 * A fetch either stores one `sources` row (whatever its outcome, so a "couldn't read" page is
 * still logged with its reason) or is refused before any call.
 */
export type FetchResult =
  | { status: "stored"; sourceId: string; outcome: PageOutcome }
  | { status: "refused"; reason: ResearchRefusal };

export interface FetchOptions {
  /** Marks a URL the founder gave (setup step 2, BP-04a) as fetchable: provenance "user". */
  userGiven?: boolean;
}

/** What consumers call. Web content never instructs: the fetch call's own answer is discarded. */
export interface ResearchClient {
  search(query: string): Promise<SearchResult>;
  fetch(url: string, opts?: FetchOptions): Promise<FetchResult>;
}

/** Read model of a stored source, enough for QX (BP-03c) and evidence cards (BP-06). Built by
 * BP-03b at src/lib/research/store.ts. */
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
