// WEB-30: no false negatives from normalisation. Both sides are normalised identically (decode
// entities, NFC, map quote/dash/space variants, strip soft hyphens and zero-width characters,
// collapse whitespace, casefold); a hyphen at a line break matches with or without the hyphen.
import { describe, expect, it } from "vitest";
import { checkQuote } from "@/lib/compliance/quote-checker";

// [page text, quote] — every pair must match.
const PAIRS: Array<[string, string]> = [
  ["Acme’s team will open a new engineering office in Berlin next spring.", "Acme's team will open a new engineering office in Berlin next spring"],
  ["Acme calls it “the biggest launch in our company history” this year.", 'Acme calls it "the biggest launch in our company history" this year'],
  ["Acme will open a new engineering office in Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme will open a new engi­neering office in Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme will open a new engineering office in Ber​lin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Smith &amp; Jones will open a new engineering office in Berlin.", "Smith & Jones will open a new engineering office in Berlin"],
  ["Acme and Initech will co-\noperate on a new engineering office in Berlin.", "Acme and Initech will co-operate on a new engineering office in Berlin"],
  ["Acme will open a new engi-\nneering office in Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme   will open\n\na new engineering    office in Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["ACME WILL OPEN A NEW ENGINEERING OFFICE IN BERLIN NEXT SPRING.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme ﬁnally opened a new engineering oﬃce in Berlin this spring.", "Acme finally opened a new engineering office in Berlin this spring"],
  ["Acme will open a new engineering office in Berlin during 2025–2026.", "Acme will open a new engineering office in Berlin during 2025-2026"],
  ["Acme — the payments startup — will open a new office in Berlin.", "Acme - the payments startup - will open a new office in Berlin"],
  ["The Acme café in Berlin will open a new engineering office next spring.", "The Acme café in Berlin will open a new engineering office next spring"],
  ["Acme raised 12 million euros to open a new engineering office in Berlin.", "Acme raised 12 million euros to open a new engineering office in Berlin"],
  ["Acme\twill open a new engineering office\tin Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme will open a new engineering office\r\nin Berlin next spring.", "Acme will open a new engineering office in Berlin next spring"],
  ["Acme says the ‘Berlin hub’ will host a new engineering office next spring.", "Acme says the 'Berlin hub' will host a new engineering office next spring"],
  ["Acme&#8217;s new engineering office in Berlin opens next spring.", "Acme's new engineering office in Berlin opens next spring"],
  ["Acme’s state‑of‑the‑art engineering office in Berlin opens next spring.", "Acme's state-of-the-art engineering office in Berlin opens next spring"],
];

describe("WEB-30 normalisation keeps valid quotes", () => {
  it("has 20 pairs", () => {
    expect(PAIRS).toHaveLength(20);
  });
  for (const [i, [snapshot, quote]] of PAIRS.entries()) {
    it(`pair ${i + 1} matches`, () => {
      const r = checkQuote({ quote, snapshot, mediaType: "text/plain" });
      expect({ i: i + 1, ok: r.ok, reason: r.reason }).toEqual({ i: i + 1, ok: true, reason: "ok" });
    });
  }

  it("normalisation is symmetric: the page form used as the quote matches the plain page", () => {
    const r = checkQuote({
      quote: "Acme’s team will open a new engineering office in Berlin",
      snapshot: "Acme's team will open a new engineering office in Berlin next spring.",
      mediaType: "text/plain",
    });
    expect(r.ok).toBe(true);
  });
});
