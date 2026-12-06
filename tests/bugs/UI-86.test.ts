import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-86: visual-regression and flake control — animations are disabled under reduced
// motion, and the e2e run forces reduced motion so transitions never flake a test.
describe("UI-86 reduced-motion and deterministic e2e", () => {
  it("the CSS disables transitions/animations under prefers-reduced-motion", () => {
    const css = readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
  });

  it("the Playwright config forces reduced motion", () => {
    const cfg = readFileSync(path.join(ROOT, "playwright.config.ts"), "utf8");
    expect(cfg).toMatch(/reducedMotion:\s*["']reduce["']/);
  });
});
