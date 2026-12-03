import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// UI-80: e2e must wait for hydration before interacting, so a click never lands on a
// dead page. The shared gotoApp fixture waits for body[data-hydrated='true'].
describe("UI-80 e2e waits for hydration", () => {
  const support = readFileSync(path.join(ROOT, "tests", "e2e", "_support.ts"), "utf8");
  it("the goto fixture waits for the hydration flag", () => {
    expect(support).toMatch(/data-hydrated/);
    expect(support).toMatch(/waitForSelector/);
  });
});
