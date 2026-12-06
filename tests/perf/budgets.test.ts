import { existsSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { BUDGETS } from "../../src/lib/ui/perf-budgets";
import { DecisionPanel } from "../../src/components/ds/DecisionPanel";

// UI-92: performance budgets on the production build. JS first-load per route <= 200KB
// gzip; and rendering the heaviest card at seeded volume stays fast.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = path.join(ROOT, "out");

function ensureBuild() {
  if (existsSync(path.join(OUT, "index.html"))) return;
  const r = spawnSync("pnpm", ["build"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error("build failed for perf rung:\n" + (r.stdout + r.stderr).slice(-1500));
}

function firstLoadJsGzipKb(htmlPath: string): number {
  const html = readFileSync(htmlPath, "utf8");
  let total = 0;
  for (const m of html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)) {
    const rel = m[1].replace(/^\//, "");
    const file = path.join(OUT, rel);
    if (existsSync(file) && statSync(file).isFile()) {
      total += gzipSync(readFileSync(file)).length;
    }
  }
  return total / 1024;
}

describe("performance budgets (UI-92)", () => {
  it("the home route first-load JS is within the gzip budget", () => {
    ensureBuild();
    const kb = firstLoadJsGzipKb(path.join(OUT, "index.html"));
    expect(kb, `home first-load JS ${kb.toFixed(1)}KB gzip`).toBeLessThanOrEqual(BUDGETS.jsKbGzip);
  });

  it("rendering the decision card at volume (200×) stays fast", () => {
    const start = Date.now();
    for (let i = 0; i < 200; i++) {
      renderToStaticMarkup(
        createElement(DecisionPanel, {
          headline: "Reach out this week",
          person: { initials: "JD", name: "Jane Doe", role: "Head of Operations" },
          stats: { emails: 4, linkedin: 2, overDays: 15 },
          actions: [{ contract: "GALLERY.approve", label: "Approve", primary: true }],
        }),
      );
    }
    expect(Date.now() - start).toBeLessThan(4000);
  });
});
