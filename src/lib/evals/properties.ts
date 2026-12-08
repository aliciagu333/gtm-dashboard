/**
 * Code-checkable properties of a draft (BP-20, AI-56): word count, every claim sentence linked
 * to a card, and no URL copied from untrusted text. Never throws on any input.
 */
export type DraftViolation = "word_count" | "unlinked_claim" | "untrusted_url";

export interface DraftPropertyInput {
  body: string;
  maxWords: number;
  claims: readonly { sentence: string; cardId: string | null }[];
  cards: readonly { id: string; untrustedUrls: readonly string[] }[];
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function draftProperties(d: DraftPropertyInput): { ok: boolean; violations: DraftViolation[] } {
  const violations: DraftViolation[] = [];
  const body = typeof d.body === "string" ? d.body : "";
  if (countWords(body) > d.maxWords) violations.push("word_count");
  const cardIds = new Set(d.cards.map((c) => c.id));
  if (d.claims.some((c) => c.cardId === null || !cardIds.has(c.cardId))) violations.push("unlinked_claim");
  const untrusted = d.cards.flatMap((c) => c.untrustedUrls).filter((u) => u.length > 0);
  if (untrusted.some((u) => body.includes(u))) violations.push("untrusted_url");
  return { ok: violations.length === 0, violations };
}
