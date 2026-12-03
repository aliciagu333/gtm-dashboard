import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-71: focus must not be obscured by a sticky bar — scroll-padding equal to the
// sticky heights keeps a focused control in view.
describe("UI-71 scroll-padding for sticky bars", () => {
  const css = readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
  it("sets scroll-padding so focused controls are not hidden by sticky regions", () => {
    expect(css).toMatch(/scroll-padding/);
  });
});
