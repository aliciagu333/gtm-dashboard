// SEC-20: secrets committed to a public repo must be caught. The fixture never
// stores a contiguous key literal (that would trip the scanner on the whole repo
// forever); the test reconstructs one into a temp dir and scans it there.
import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanSecrets, scanText } from "../../tooling/checks/secret-scan.mjs";
import { ROOT } from "../support/helpers";

// Build the secret-shaped string from parts so no literal is committed.
const fakeAnthropicKey = ["sk", "ant", "api03", "A".repeat(40)].join("-");
const fakeGoogleKey = "AIza" + "B".repeat(35);

describe("SEC-20 secret scan", () => {
  it("detects an Anthropic and a Google key shape in text", () => {
    expect(scanText(fakeAnthropicKey).length).toBeGreaterThan(0);
    expect(scanText(fakeGoogleKey).length).toBeGreaterThan(0);
  });

  it("flags a planted secret written into a temp directory", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gtm-secret-"));
    try {
      writeFileSync(path.join(dir, "leak.ts"), `export const KEY = "${fakeAnthropicKey}";\n`);
      const r = scanSecrets({ paths: [dir] });
      expect(r.ok).toBe(false);
      expect(r.violations.join("\n")).toMatch(/leak\.ts/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds no secret in the committed source tree", () => {
    const r = scanSecrets({ paths: [path.join(ROOT, "src"), path.join(ROOT, "tooling")] });
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });
});
