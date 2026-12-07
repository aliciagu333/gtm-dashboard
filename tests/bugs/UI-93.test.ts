import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { compareNames, isolate, personCompanyLine } from "@/lib/ui/names";
import { NameText } from "@/components/ds/NameText";

// UI-93 (home BP-05b, also BP-06, BP-15): right-to-left and non-Latin names break
// mixed-direction lines. Untrusted strings are direction-isolated in the UI (<bdi>) and in
// plain-text lines (U+2068 FSI ... U+2069 PDI); names sort predictably with a collator.
//
// API fixed here: isolate(s) -> "⁨" + displayName(s) + "⁩";
// personCompanyLine(name, company) -> isolate(name) + " · " + isolate(company);
// compareNames(a, b, locale = "en") -> collator order (base sensitivity, numeric), ties by
// the raw string so the order is total.

const CORPUS = [
  "Acme",
  "acme 2",
  "Acme 10",
  "Ärzte GmbH", // Ärzte
  "Zeta",
  "שלום בע\"מ", // Hebrew, with a quote mark
  "شركة النور", // Arabic
  "東京テック", // Japanese
  "🚀 Rocket Co", // emoji first
  "Acme​", // zero-width
];

describe("UI-93 right-to-left and mixed-direction names", () => {
  it("plain-text lines isolate each untrusted string", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-93 "Wrap untrusted strings with direction isolation ... in plain-text lines"
    const arabic = CORPUS[6];
    expect(isolate(arabic)).toBe(`⁨${arabic}⁩`);
    expect(personCompanyLine("سارة", arabic)).toBe(`⁨سارة⁩ · ⁨${arabic}⁩`);
    // an embedded override cannot leak out of its isolate
    expect(isolate("‮Acme")).toBe("⁨Acme⁩");
  });

  it("every corpus name renders isolated in the UI, text intact", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-93 "test corpus with Arabic, Hebrew, CJK and emoji names"
    for (const n of CORPUS) {
      const html = renderToStaticMarkup(createElement(NameText, { text: n }));
      expect(html).toMatch(/<bdi|dir="auto"/);
      const visible = html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      expect(visible).toBe(n.replace(/​/g, ""));
    }
  });

  it("sorting is predictable: numeric-aware, accent- and case-insensitive, zero-width ignored", () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT5 "they display in the right order and sort predictably (UI-62, UI-93)"
    const sorted = [...CORPUS].sort(compareNames);
    const pos = (s: string) => sorted.indexOf(s);
    expect(pos("acme 2")).toBeLessThan(pos("Acme 10")); // numeric
    expect(pos("Acme")).toBeLessThan(pos("acme 2"));
    expect(pos("Ärzte GmbH")).toBeGreaterThan(pos("Acme 10")); // Ä sorts with A, after "Acme ..."
    expect(pos("Ärzte GmbH")).toBeLessThan(pos("Zeta"));
    expect(Math.abs(pos("Acme") - pos("Acme​"))).toBe(1); // the zero-width twin sits next to it
  });

  it("the order is total and independent of input order", () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT5 "sort predictably"
    const base = [...CORPUS].sort(compareNames);
    for (let k = 0; k < 20; k++) {
      const shuffled = [...CORPUS].sort(() => Math.random() - 0.5);
      expect(shuffled.sort(compareNames)).toEqual(base);
    }
    for (const a of CORPUS) for (const b of CORPUS) if (a !== b) expect(compareNames(a, b)).not.toBe(0);
  });
});
