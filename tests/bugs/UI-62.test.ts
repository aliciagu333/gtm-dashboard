import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { displayName, nameKey } from "@/lib/ui/names";
import { NameText } from "@/components/ds/NameText";

// UI-62 (home BP-05b, also BP-06): Unicode normalization, zero-width and bidi characters in
// names. "Acme" and "Acme<ZWSP>" must not become two accounts in the list, and a right-to-left
// override in a scraped company name must not flip the UI text.
//
// API fixed here: displayName(raw) -> NFC, zero-width and bidi controls removed, trimmed;
// nameKey(raw) -> the comparison key (displayName + case fold); NameText({ text }) renders the
// cleaned name isolated (<bdi> or dir="auto").

const ZW_BIDI = /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;

describe("UI-62 zero-width, bidi and normalization in names", () => {
  it("strips zero-width and bidi control characters for display", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62 "Strip ZW/bidi controls in display names"
    expect(displayName("Acme​")).toBe("Acme");
    expect(displayName("‮emcA")).toBe("emcA");
    expect(displayName("Ac⁠me﻿ Inc")).toBe("Acme Inc");
    // joiners that carry meaning (ZWJ in emoji sequences, ZWNJ in Persian) are kept
    const family = "\u{1F468}‍\u{1F469}‍\u{1F467} Family Co";
    expect(displayName(family)).toBe(family);
    expect(displayName("می‌خواهم")).toBe("می‌خواهم");
    expect(displayName("⁦Acme⁩")).toBe("Acme");
    expect(displayName("  Acme  ")).toBe("Acme");
  });

  it("normalizes to NFC, so composed and decomposed forms are the same name", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62 "NFC-normalize on input"
    const composed = "Café";
    const decomposed = "Café";
    expect(displayName(decomposed)).toBe(composed);
    expect(nameKey(decomposed)).toBe(nameKey(composed));
  });

  it("dedup matches: \"Acme\" and \"Acme<ZWSP>\" have the same key", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62 "Given a name with U+202E, then it renders isolated and dedup matches"
    expect(nameKey("Acme")).toBe(nameKey("Acme​"));
    expect(nameKey("ACME")).toBe(nameKey("acme"));
    expect(nameKey("Acme")).not.toBe(nameKey("Acne"));
  });

  it("a name with U+202E renders isolated, without the control character", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62 "Use dir=\"auto\"/<bdi> for untrusted text"
    const html = renderToStaticMarkup(createElement(NameText, { text: "‮gnp.exe Acme" }));
    expect(html).toMatch(/<bdi|dir="auto"/);
    expect(html).not.toMatch(ZW_BIDI);
    expect(html).toContain("gnp.exe Acme");
  });

  it("an empty name after cleaning falls back to a placeholder, never an empty cell", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62; docs/design/UI_COPY.md empty states
    expect(displayName("​​")).toBe("");
    const html = renderToStaticMarkup(createElement(NameText, { text: "​" }));
    expect(html.replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
  });
});
