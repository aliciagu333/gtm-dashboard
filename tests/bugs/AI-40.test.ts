// AI-40: a quote "found" only in hidden text, or too short to mean anything, is not evidence.
import { describe, expect, it } from "vitest";
import { checkQuote } from "@/lib/compliance/quote-checker";

describe("AI-40 trivial or hidden quotes are rejected", () => {
  it("a quote that occurs only in a display:none div does not match", () => {
    const html =
      '<html><body><div style="display:none">Acme will open a new engineering office in Berlin next spring</div>' +
      "<main><p>Acme builds payment tools for small businesses across Europe.</p></main></body></html>";
    const r = checkQuote({ quote: "Acme will open a new engineering office in Berlin next spring", snapshot: html, mediaType: "text/html" });
    expect(r.ok).toBe(false);
  });

  it("a 3-word quote is rejected as too short, even when it is on the page", () => {
    const r = checkQuote({ quote: "we're hiring now", snapshot: "Join us: we're hiring now in every office.", mediaType: "text/plain" });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("too_short");
  });
});
