// Contract CT-W/draft-input (D203): the one draft-input query BP-06 builds
// (src/lib/research/draft-input.ts). BP-07's writer reads only this (no stale cards, no cards
// flagged Wrong, no sources with injection_suspected); BP-25 adds founder evidence through it.
import type { ProofPermission } from "./enums";

export interface DraftCard {
  cardId: string;
  claim: string;
  /** The verified quote (excerpt found on the page, GC-F4). */
  quote: string;
  sourceUrl: string;
  fetchedAt: string;
  strength: "strong" | "some" | "none";
}

export interface DraftInput {
  accountId: string;
  whyThem: DraftCard[];
  whyNow: DraftCard[];
  /** Proof the writer may use, each at its recorded permission level. */
  proof: Array<{ proofId: string; permission: ProofPermission; text: string }>;
}

export interface DraftInputReader {
  /** null when the account has no sourced Why them and Why now: such an account is never drafted. */
  forAccount(ws: string, accountId: string): Promise<DraftInput | null>;
}

/** What a proof item at a permission level may show (BP-06's single permission function; BP-18
 * wires the proof library into it, CC-09). */
export interface ProofPolicy {
  allows(permission: ProofPermission, use: "name" | "logo" | "quote" | "metric"): boolean;
}
