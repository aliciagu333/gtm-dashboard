import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { passingBpsFromBuildLog } from "../../tooling/checks/bug-presence.mjs";

// D177: builders write their log row to docs/build-log/BP-NN.md (fewer shared-file conflicts);
// a docs thread folds rows into BUILD_LOG.md later. Rung activation and bug-presence must see a
// passing prompt from either place, so no rung goes quiet between a merge and the fold-in.
function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "buildlog-"));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}

describe("passing prompts come from BUILD_LOG.md and docs/build-log/*.md (D177)", () => {
  it("reads a pass row from a per-prompt build-log file", () => {
    const root = repo({
      "docs/BUILD_LOG.md": "# Build log\n| BP-03a | 2026-12-06 | t | **PASS** | e | none |\n",
      "docs/build-log/BP-03d.md": "# BP-03d\n| BP-03d | 2026-12-07 | t | **PASS** | e | none |\n",
    });
    expect(passingBpsFromBuildLog(root).sort()).toEqual(["BP-03a", "BP-03d"]);
  });

  it("ignores FAILING rows and non-pass rows in per-prompt files", () => {
    const root = repo({
      "docs/build-log/BP-03e.md": "| BP-03e | 2026-12-07 | FAILING (stop hook) | pass? no | open |\n",
      "docs/build-log/BP-04a.md": "| BP-04a | 2026-12-07 | t | in progress | e | open |\n",
    });
    expect(passingBpsFromBuildLog(root)).toEqual([]);
  });

  it("works when only BUILD_LOG.md exists (no build-log folder yet)", () => {
    const root = repo({ "docs/BUILD_LOG.md": "| BP-02 | 2026-12-03 | t | **PASS** | e | none |\n" });
    expect(passingBpsFromBuildLog(root)).toEqual(["BP-02"]);
  });

});
