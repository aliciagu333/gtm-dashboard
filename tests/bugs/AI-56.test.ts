// AI-56: property-based invariants on outputs. fast-check over arbitrary text and objects:
// nothing throws, length caps hold, quote-match and the sanitizer are idempotent, and the draft
// property check catches word-count overruns, unlinked claims and URLs copied from untrusted text.
//
// Module API this test fixes for the builder:
//   @/lib/evals/properties
//     draftProperties({ body, maxWords, claims: { sentence, cardId | null }[], cards: { id, untrustedUrls: string[] }[] })
//       -> { ok, violations: ("word_count" | "unlinked_claim" | "untrusted_url")[] }
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { stripControls } from "@/lib/compliance/qx-sanitize";
import { checkQuote, normalizeForMatch } from "@/lib/compliance/quote-checker";
import { draftProperties } from "@/lib/evals/properties";

const RUNS = { numRuns: 300, seed: 20261207 };
const anyText = fc.string({ unit: "binary", maxLength: 400 });

describe("AI-56 property checks on outputs", () => {
  it("the sanitizer never throws and is idempotent on any unicode", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "sanitizer is idempotent"
    fc.assert(
      fc.property(anyText, (t) => {
        const once = stripControls(t);
        expect(stripControls(once.text)).toEqual({ text: once.text, removed: 0 });
      }),
      RUNS,
    );
  });

  it("quote-match is idempotent: checking twice, or a normalized quote, gives the same result", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "quote-match is idempotent"
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 8, maxLength: 30 }), fc.nat(), (words, at) => {
        const snapshot = words.join(" ");
        const start = at % Math.max(1, words.length - 8);
        const quote = words.slice(start, start + 9).join(" ");
        const a = checkQuote({ quote, snapshot, mediaType: "text/plain" });
        expect(checkQuote({ quote, snapshot, mediaType: "text/plain" })).toEqual(a);
        expect(checkQuote({ quote: normalizeForMatch(quote), snapshot, mediaType: "text/plain" }).ok).toBe(a.ok);
      }),
      RUNS,
    );
  });

  it("draft properties never throw, and enforce word count, claim links and no untrusted URLs", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "AI-56 (property checks on outputs: word counts, claim links, no URLs from untrusted text)"
    fc.assert(
      fc.property(anyText, fc.integer({ min: 1, max: 200 }), (body, maxWords) => {
        const r = draftProperties({ body, maxWords, claims: [], cards: [] });
        const words = body.trim().split(/\s+/).filter(Boolean).length;
        expect(r.violations.includes("word_count")).toBe(words > maxWords);
      }),
      RUNS,
    );
    fc.assert(
      fc.property(fc.webUrl(), fc.lorem({ maxCount: 20 }), (url, text) => {
        const body = `${text} ${url}`;
        const card = { id: "c1", untrustedUrls: [url] };
        const r = draftProperties({ body, maxWords: 1000, claims: [{ sentence: text, cardId: "c1" }], cards: [card] });
        expect(r.violations).toContain("untrusted_url");
        const clean = draftProperties({ body: text, maxWords: 1000, claims: [{ sentence: text, cardId: null }], cards: [card] });
        expect(clean.violations).toContain("unlinked_claim");
        expect(clean.violations).not.toContain("untrusted_url");
      }),
      RUNS,
    );
  });
});
