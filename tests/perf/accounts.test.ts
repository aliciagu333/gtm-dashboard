import { existsSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUDGETS } from "../../src/lib/ui/perf-budgets";

// UI-92 (re-tested at BP-05b): the Accounts route's first-load JS stays within the gzip
// budget on the production build (the 2,000-account LCP/INP check is in the e2e).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = path.join(ROOT, "out");

function ensureBuild() {
  if (existsSync(path.join(OUT, "accounts", "index.html")) || existsSync(path.join(OUT, "accounts.html"))) return;
  const r = spawnSync("pnpm", ["build"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error("build failed for perf rung:\n" + (r.stdout + r.stderr).slice(-1500));
}

function firstLoadJsGzipKb(htmlPath: string): number {
  const html = readFileSync(htmlPath, "utf8");
  let total = 0;
  for (const m of html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)) {
    const file = path.join(OUT, m[1].replace(/^\//, ""));
    if (existsSync(file) && statSync(file).isFile()) total += gzipSync(readFileSync(file)).length;
  }
  return total / 1024;
}

describe("performance budgets: Accounts (UI-92)", () => {
  it("the /accounts route first-load JS is within the gzip budget", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-92 "JS ≤200 KB gzip per route"; prompts/BP-05b-accounts-screens.md AT8
    ensureBuild();
    const html = existsSync(path.join(OUT, "accounts", "index.html")) ? path.join(OUT, "accounts", "index.html") : path.join(OUT, "accounts.html");
    expect(existsSync(html), "out/accounts must be built (BP-05b adds the route)").toBe(true);
    const kb = firstLoadJsGzipKb(html);
    expect(kb, `accounts first-load JS ${kb.toFixed(1)}KB gzip`).toBeLessThanOrEqual(BUDGETS.jsKbGzip);
  });
});
