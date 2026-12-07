import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { FitBadge } from "@/components/ds/FitBadge";

// UI-59 (home BP-05b): fit shown as a percentage through chart or tooltip defaults. Fit is
// always "Meets N of 10" (plus "Required n of n" at pre-seed) from one shared FitBadge; no
// fit component formats a percentage.
//
// API fixed here: FitBadge({ met, unknown?, requiredMet?, requiredTotal? }) renders
// "Meets N of 10" and, when requiredTotal is given, "Required n of n"; its ⓘ text (title or
// tooltip) is words only.

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("UI-59 fit is never a percentage", () => {
  it("an account meeting 7 of 10 reads \"Meets 7 of 10\" with no % anywhere in the markup", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-59 "Given an account meeting 7 of 10, then text \"Meets 7 of 10\" and no \"%\" in fit UI"
    const html = renderToStaticMarkup(createElement(FitBadge, { met: 7, unknown: 1 }));
    expect(text(html)).toMatch(/Meets 7 of 10/);
    expect(html).not.toMatch(/%|percent|\b7\s*\/\s*10\b|0\.7\b|score|confidence/i);
  });

  it("pre-seed adds \"Required n of n\"", () => {
    // @spec: prompts/BP-05b-accounts-screens.md critical "plus \"Required n of n\" at pre-seed"
    const html = renderToStaticMarkup(createElement(FitBadge, { met: 6, unknown: 0, requiredMet: 2, requiredTotal: 3 }));
    expect(text(html)).toMatch(/Meets 6 of 10/);
    expect(text(html)).toMatch(/Required 2 of 3/);
    expect(html).not.toMatch(/%/);
  });

  it("every value 0..10 renders words, never a fraction or percentage", () => {
    // @spec: docs/design/UI_COPY.md "Fit: \"Meets 8 of 10\" (never \"8/10\", \"fits\" or a %)"
    for (let n = 0; n <= 10; n++) {
      const html = renderToStaticMarkup(createElement(FitBadge, { met: n }));
      expect(text(html)).toContain(`Meets ${n} of 10`);
      expect(html).not.toMatch(/%|\/\s*10|\bfits\b/);
    }
  });

  it("no fit or Accounts component formats a percentage (grep: Intl percent, toFixed, a literal % after a value)", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-59 prevention "A grep test on `%` near fit components"
    const files: string[] = ["src/components/ds/FitBadge.tsx"];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f)) files.push(p);
      }
    };
    walk("src/components/accounts");
    walk("src/app/accounts");
    walk("src/lib/accounts");
    const banned = /style:\s*["']percent["']|\.toFixed\(|\}\s*%|["'`]\s*%\s*["'`]|\+\s*["'`]%/;
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(banned);
  });
});
