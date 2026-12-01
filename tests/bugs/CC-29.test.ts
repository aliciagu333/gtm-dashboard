// CC-29: CLAUDE.md must stay short (<=150 lines) so critical rules are not lost.
import { describe, expect, it } from "vitest";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkClaudeMd } from "../../tooling/checks/claude-md.mjs";
import { ROOT } from "../support/helpers";

describe("CC-29 CLAUDE.md size", () => {
  it("passes the project's CLAUDE.md", () => {
    const r = checkClaudeMd({ root: ROOT, maxLines: 150 });
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });

  it("flags a bloated CLAUDE.md", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gtm-claudemd-"));
    try {
      writeFileSync(path.join(dir, "CLAUDE.md"), "x\n".repeat(200));
      const r = checkClaudeMd({ root: dir, maxLines: 150 });
      expect(r.ok).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
