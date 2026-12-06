import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-72: interactive targets are at least 24×24 px (2.5.8). Buttons, links and the ⓘ
// carry a min height/width.
describe("UI-72 target size >= 24px", () => {
  const css = readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
  it("defines a 24px minimum target on interactive classes", () => {
    expect(css).toMatch(/min-height:\s*24px/);
    // the ⓘ and inline link both guarantee a 24px hit area
    expect(css).toMatch(/min-width:\s*24px/);
  });
});
