import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-73: reflow at 320px / 400% zoom (1.4.10). Single column under the breakpoint; the
// rail becomes a bottom tab bar; wide tables get a scroll container, not the page.
describe("UI-73 reflow at 320px", () => {
  const css = readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
  it("has a max-width media query that collapses the shell to one column", () => {
    expect(css).toMatch(/@media[^{]*max-width:\s*860px/);
  });
  it("gives wide tables their own horizontal scroll container", () => {
    expect(css).toMatch(/overflow-x:\s*auto/);
  });
});
