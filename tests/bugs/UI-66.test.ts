import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-66: very long or unbroken text must not break layout — overflow-wrap:anywhere and
// min-width:0 in flex so a 120-char company name never hides the Approve button.
describe("UI-66 long text wraps", () => {
  const css = readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
  it("the design-system CSS sets overflow-wrap:anywhere and a min-width:0 wrap guard", () => {
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/min-width:\s*0/);
  });
});
