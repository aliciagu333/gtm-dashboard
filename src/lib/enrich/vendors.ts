/**
 * Data vendors the founder can connect with their own key (BP-30, D630). None is cleared yet, so
 * production lists none. A vendor joins this list only by a D# that records its written statement
 * that no data is LinkedIn-derived (GC-G1), its free tier without a card (R37), and its API host
 * added to CONNECT_SRC with the SEC-50 test updated. Tests inject a fixture vendor instead.
 */
export interface EnrichVendor {
  id: string;
  name: string;
  /** The vendor's written statement that none of its data is derived from LinkedIn (GC-G1). */
  noLinkedInStatement: string;
  /** A free tier that needs no card (R37). */
  freeTierNoCard: boolean;
  /** The worst-case cost of one account, for the estimate and the cap. */
  costPerAccountUsd: number;
  enrich(key: string, domain: string): Promise<{ ok: true; status: number; fields: Record<string, unknown> } | { ok: false; status: number }>;
}

export const PRODUCTION_VENDORS: readonly EnrichVendor[] = [];

/** A vendor may be used only with both written conditions on record. */
export function isCleared(v: EnrichVendor): boolean {
  return v.noLinkedInStatement.trim().length > 0 && v.freeTierNoCard === true && /^[a-z0-9_-]{1,40}$/.test(v.id);
}
