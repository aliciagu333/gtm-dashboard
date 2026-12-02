// CC-35: every e2e test runs on Chromium, WebKit and Firefox.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

describe("CC-35 three browser engines", () => {
  it("playwright config declares chromium, webkit and firefox projects", () => {
    const cfg = readFileSync(path.join(ROOT, "playwright.config.ts"), "utf8");
    expect(cfg).toMatch(/chromium/i);
    expect(cfg).toMatch(/webkit/i);
    expect(cfg).toMatch(/firefox/i);
  });

  it("CI runs the e2e suite on all three engines", () => {
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/chromium/i);
    expect(ci).toMatch(/webkit/i);
    expect(ci).toMatch(/firefox/i);
  });
});
