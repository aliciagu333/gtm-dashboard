import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-88: tests must not share state across parallel workers. Playwright runs fully
// parallel with no retries, and each test drives its own in-browser config via gotoApp.
describe("UI-88 isolated parallel tests", () => {
  it("the Playwright config is fully parallel with retries 0", () => {
    const cfg = readFileSync(path.join(ROOT, "playwright.config.ts"), "utf8");
    expect(cfg).toMatch(/fullyParallel:\s*true/);
    expect(cfg).toMatch(/retries:\s*0/);
  });
});
