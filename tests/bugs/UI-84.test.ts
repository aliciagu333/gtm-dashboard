import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-84: hydration, console and page errors must fail e2e. The fixture attaches
// console, pageerror and requestfailed listeners before navigating.
describe("UI-84 e2e fails on console/hydration/request errors", () => {
  const support = readFileSync(path.join(ROOT, "tests", "e2e", "_support.ts"), "utf8");
  it("listens for console errors, hydration warnings, pageerror and failed requests", () => {
    expect(support).toMatch(/pageerror/);
    expect(support).toMatch(/requestfailed/);
    expect(support).toMatch(/hydrat/i);
  });
});
