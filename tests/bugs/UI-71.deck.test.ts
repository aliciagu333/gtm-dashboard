// UI-71 re-test for BP-08: tabbing through the deck never leaves the focused control hidden under
// the sticky progress bar: the deck's sticky bar exists in the stylesheets and the page's
// scroll-padding uses a token, so it tracks the bar's height. (The e2e tab-through checks
// elementFromPoint on the real deck.)
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { walk } from "../../tooling/checks/_util.mjs";

describe("UI-71 sticky deck bars leave focus visible", () => {
  it("a sticky deck progress bar is styled, and scroll-padding uses a token", () => {
    const css = walk([path.join(ROOT, "src")], { exts: [".css"] }).map((f) => readFileSync(f, "utf8")).join("\n");
    expect(css).toMatch(/\.deck[\w-]*[^{]*\{[^}]*position:\s*sticky/);
    expect(css).toMatch(/scroll-padding-(top|block-start)?:?[^;]*var\(--/);
  });
});
