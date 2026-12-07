// The deployed site was blank because the build pinned no inline-script hash into the CSP
// (D189). These pin the finaliser and the pre-upload check so it cannot happen again (D194).
import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import path from "node:path";
import { inlineScriptHashes, pinHashes, finaliseCsp } from "../../tooling/csp-inject.mjs";
import { checkInlineScriptHashes, checkHeadersLimits } from "../../tooling/ops/check-headers.mjs";

const BASE = "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'\n";
const sha = (body: string) => `'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`;

function site(pages: Record<string, string>, headers = BASE) {
  const dir = mkdtempSync(path.join(tmpdir(), "csp-"));
  for (const [rel, html] of Object.entries(pages)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), html);
  }
  writeFileSync(path.join(dir, "_headers"), headers);
  return dir;
}

const PAGE = `<html><head><script>self.a=1</script><script src="/_next/x.js"></script>
<script data-src="lazy">self.b=2</script></head><body><script></script></body></html>`;

describe("csp-inject (D189, D194)", () => {
  it("hashes every inline script in nested pages, and only inline ones", () => {
    // `out` in the path on purpose: the old shared walker skipped any directory named out.
    const dir = site({ "index.html": PAGE, "out/deep/page.html": "<script>self.c=3</script>" });
    expect(new Set(inlineScriptHashes(dir))).toEqual(new Set([sha("self.a=1"), sha("self.b=2"), sha("self.c=3")]));
  });

  it("pins the hashes right after 'self' and keeps the other tokens", () => {
    const out = pinHashes(BASE, [sha("self.a=1")]);
    expect(out).toContain(`script-src 'self' ${sha("self.a=1")} 'wasm-unsafe-eval';`);
  });

  it("is idempotent: a second run replaces the old hashes instead of adding to them", () => {
    const once = pinHashes(BASE, [sha("old")]);
    const twice = pinHashes(once, [sha("new")]);
    expect(twice).not.toContain(sha("old"));
    expect(twice).toBe(pinHashes(BASE, [sha("new")]));
    expect(pinHashes(twice, [sha("new")])).toBe(twice);
  });

  it("refuses a build with no inline script rather than ship a CSP without hashes", () => {
    const dir = site({ "index.html": "<html><script src='/a.js'></script></html>" });
    const r = finaliseCsp({ outDir: dir });
    expect(r.ok).toBe(false);
    expect(readFileSync(path.join(dir, "_headers"), "utf8")).toBe(BASE);
  });

  it("writes the pinned policy into _headers", () => {
    const dir = site({ "index.html": PAGE });
    expect(finaliseCsp({ outDir: dir }).ok).toBe(true);
    expect(checkInlineScriptHashes(dir, readFileSync(path.join(dir, "_headers"), "utf8")).ok).toBe(true);
  });
});

describe("pre-upload CSP check (D189, D194)", () => {
  it("fails when any inline script's hash is missing from script-src", () => {
    const dir = site({ "index.html": PAGE });
    const partial = pinHashes(BASE, [sha("self.a=1")]);
    const r = checkInlineScriptHashes(dir, partial);
    expect(r.ok).toBe(false);
    expect(r.violations.join()).toMatch(/missing 1 of 2/);
  });

  it("fails with no inline scripts and with no build output at all", () => {
    expect(checkInlineScriptHashes(site({ "index.html": "<p></p>" }), BASE).ok).toBe(false);
    expect(checkInlineScriptHashes(path.join(tmpdir(), "no-such-build-dir-x"), BASE).ok).toBe(false);
  });

  it("fails a _headers line Cloudflare would drop (over 2,000 characters)", () => {
    const hashes = Array.from({ length: 60 }, (_, i) => sha(`s${i}`));
    expect(checkHeadersLimits(pinHashes(BASE, hashes.slice(0, 10))).ok).toBe(true);
    const r = checkHeadersLimits(pinHashes(BASE, hashes));
    expect(r.ok).toBe(false);
    expect(r.violations.join()).toMatch(/line 2 is \d+ characters/);
  });
});
