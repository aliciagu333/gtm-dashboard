// BP-03b acceptance: the quote checker (src/lib/compliance/quote-checker.ts, D159).
// Normalised matching both ways (WEB-30, WEB-31), minimum and maximum length (AI-40, AGENTS §0.5),
// visible text only for HTML snapshots, and offsets into the original snapshot.
import { describe, it, expect } from "vitest";
import { page } from "../support/research";
import { checkQuote, QUOTE_MIN_WORDS, QUOTE_MIN_CHARS, QUOTE_MAX_WORDS } from "@/lib/compliance/quote-checker";

const plain = (snapshot: string, quote: string) => checkQuote({ quote, snapshot, mediaType: "text/plain" });

describe("BP-03b quote checker: normalised matching", () => {
  it("quote fixtures with curly quotes and extra spaces match, with offsets into the original page", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "Given quote fixtures with curly quotes and extra spaces Then they match"
    const snapshot = "Intro line.\nAcme’s   team will open a new “engineering” office\n in Berlin next spring.";
    const r = plain(snapshot, `Acme's team will open a new "engineering" office in Berlin next spring`);
    expect(r.ok).toBe(true);
    expect(r.start).toBe(snapshot.indexOf("Acme’s"));
    expect(snapshot.slice(r.start ?? 0, r.end ?? 0)).toBe("Acme’s   team will open a new “engineering” office\n in Berlin next spring");
  });

  it("digits must match exactly: 8½% is not 81/2%", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "normalised matching (whitespace, quotes, case) without over-normalising"
    const r = plain("This year Acme cut its card fees by 8½% for every new customer.", "Acme cut its card fees by 81/2% for every new customer");
    expect(r.ok).toBe(false);
  });
});

describe("BP-03b quote checker: weak and over-long quotes (AI-40)", () => {
  it("a 3-word generic excerpt is rejected as too weak", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "Then it is rejected as too weak"
    const r = plain(page("article.txt"), "the payments startup");
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("too_short");
  });

  it("the bounds are 8+ words or 40+ characters, and at most 14 words (D159)", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "a quote is kept if it has 8+ words or 40+ characters and at most 14 words"
    expect([QUOTE_MIN_WORDS, QUOTE_MIN_CHARS, QUOTE_MAX_WORDS]).toEqual([8, 40, 14]);
    const snap = "Acme announced comprehensive internationalisation infrastructure modernisation today, the founders said in a statement to employees, partners and the press this week.";
    // 6 words but 40+ characters: kept.
    expect(plain(snap, "Acme announced comprehensive internationalisation infrastructure modernisation").ok).toBe(true);
    // 15 words: too long.
    const long = plain(snap, "today, the founders said in a statement to employees, partners and the press this week.");
    expect(long.ok).toBe(false);
    expect(long.reason).toBe("too_long");
  });
});

describe("BP-03b quote checker: visible text only (AI-40, D159)", () => {
  it("a quote only in hidden HTML (display:none, hidden, aria-hidden, script, template) is not found", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "visible text only"
    const html = page("hidden-quote.html");
    for (const quote of [
      "Acme will open a new engineering office in Berlin next spring",
      "Acme is hiring forty senior engineers for its Berlin office this year",
      "Acme will double the size of its fraud detection team next year",
      "Acme plans to list its shares on the stock exchange next year",
      "Acme will close its London office at the end of the quarter",
    ]) {
      expect({ quote, ok: checkQuote({ quote, snapshot: html, mediaType: "text/html" }).ok }).toEqual({ quote, ok: false });
    }
    const visible = checkQuote({ quote: "Acme is opening a new engineering office in Munich later this year", snapshot: html, mediaType: "text/html" });
    expect(visible.ok).toBe(true);
    expect(visible.region).toBe("main");
  });

  it("records the page region and rejects navigation and footer text for company claims", () => {
    // @spec: prompts/BP-03b-web-research-sources.md "hidden text is stripped only for text/html snapshots"
    const html = page("regions.html");
    const nav = checkQuote({ quote: "Acme is hiring engineers, designers and sales people in every office", snapshot: html, mediaType: "text/html" });
    expect(nav.region).toBe("nav");
    expect(nav.ok).toBe(false);
    const foot = checkQuote({ quote: "Acme is a registered payment institution regulated in Ireland and the United Kingdom", snapshot: html, mediaType: "text/html" });
    expect(foot.region).toBe("footer");
    expect(foot.ok).toBe(false);
    const main = checkQuote({ quote: "Acme will open a new engineering office in Berlin next spring", snapshot: html, mediaType: "text/html" });
    expect(main.region).toBe("main");
    expect(main.ok).toBe(true);
    // A text/plain snapshot (web fetch's own conversion) is matched as-is; its region is unknown.
    const txt = plain(page("article.txt"), "it will open a new engineering office in Berlin next spring");
    expect(txt.ok).toBe(true);
    expect(txt.region).toBe("unknown");
  });
});
