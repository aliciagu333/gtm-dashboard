// WEB-31: no false positives from over-normalisation. NFC plus a small explicit mapping table,
// never NFKC: digits and number forms must match exactly.
import { describe, expect, it } from "vitest";
import { checkQuote, normalizeForMatch } from "@/lib/compliance/quote-checker";

const no = (snapshot: string, quote: string) => checkQuote({ quote, snapshot, mediaType: "text/plain" }).ok;

describe("WEB-31 numbers are never over-normalised", () => {
  it("page 8½% does not match quote 81/2%", () => {
    expect(no("Acme cut its card fees by 8½% for every new customer this year.", "Acme cut its card fees by 81/2% for every new customer")).toBe(false);
  });

  it("full-width, superscript and different digits do not match", () => {
    expect(no("Acme raised １２ million euros to open a new office in Berlin.", "Acme raised 12 million euros to open a new office in Berlin")).toBe(false);
    expect(no("Acme leased 300 m² of office space in central Berlin this spring.", "Acme leased 300 m2 of office space in central Berlin this spring")).toBe(false);
    expect(no("Acme raised 12 million euros to open a new office in Berlin.", "Acme raised 13 million euros to open a new office in Berlin")).toBe(false);
  });

  it("the normaliser is not NFKC", () => {
    expect(normalizeForMatch("8½")).not.toBe(normalizeForMatch("81/2"));
    expect(normalizeForMatch("１２")).not.toBe(normalizeForMatch("12"));
  });
});
