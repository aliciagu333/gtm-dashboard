// UI-63 (BP-07): a plain-text paste handler that normalizes whitespace; pasted HTML is stored as
// plain text; invisible characters can be shown on request.
import { describe, expect, it } from "vitest";
import { cleanPasted, showInvisibles } from "@/lib/drafts/clean";

describe("UI-63 pasted HTML becomes plain text", () => {
  it("strips tags and hidden elements, normalizes nbsp, zero-width and tabs", () => {
    expect(cleanPasted("<p>Hi&nbsp;&nbsp;Mei,</p><p style=\"display:none\">x</p><p>thanks​\tagain</p>")).toBe("Hi Mei,\n\nthanks again");
  });
  it("shows invisible characters on request", () => {
    expect(showInvisibles("a​b c")).toBe("a[ZWSP]b[NBSP]c");
  });
});
