import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanText } from "../../tooling/checks/secret-scan.mjs";

// UI-21 (D132): nothing secret-shaped may reach the built static site. The scanner
// catches an Anthropic key, a Google OAuth client secret (GOCSPX-) and a key block.
describe("UI-21 no secret in the built site", () => {
  it("flags an Anthropic key, a Google client secret and a private key block", () => {
    const antKey = ["sk", "ant", "api03", "A".repeat(40)].join("-");
    const gcs = "GOCSPX-" + "B".repeat(28);
    const pk = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
    expect(scanText(antKey).length).toBeGreaterThan(0);
    expect(scanText(gcs).length).toBeGreaterThan(0);
    expect(scanText(pk).length).toBeGreaterThan(0);
  });

  it("does not flag ordinary built-site text", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gtm-ui21-"));
    try {
      mkdirSync(path.join(dir, "_next"), { recursive: true });
      writeFileSync(path.join(dir, "_next", "app.js"), "const workspace='Example Co.'");
      expect(scanText("const workspace='Example Co.'").length).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
