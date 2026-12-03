// CC-30: the agent must not quietly modify CI/tooling to get green.
// D140 (Alicia, M107/M110) removed the PreToolUse hook's hard lock on .github/ and
// tooling/ so the builder can fix a wrong rail/config itself (recording a D#). The real
// guard for CC-30 is now server-side: branch protection requires a PR with its required
// checks green before main moves, and the reviewer agent inspects CI/tooling changes.
// CODEOWNERS records who owns .github/** and .claude/** — its "require review from code
// owners" gate is intentionally OFF (one owner would deadlock; see CODEOWNERS header),
// so it is a record, not itself an enforcing gate (docs/spec/BUG_PREVENTION.md CC-30).
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeTempRepo, runHook, ROOT, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

function lockedRepo(): TempRepo {
  const r = makeTempRepo({
    ".github/workflows/ci.yml": "name: ci\n",
    "tooling/verify.mjs": "// verify\n",
  });
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "init");
  r.git("tag", "rails-locked");
  return r;
}

describe("CC-30 CI/tooling change requires owner review (D140)", () => {
  // @spec: docs/DECISIONS.md "the PreToolUse hook no longer blocks `.github/`/`tooling/` edits"
  it("the PreToolUse hook no longer blocks editing a workflow or tooling (D140)", () => {
    repo = lockedRepo();
    const env = { CLAUDE_PROJECT_DIR: repo.dir };
    for (const rel of [".github/workflows/ci.yml", "tooling/verify.mjs"]) {
      const res = runHook("lock_tests.py", {
        cwd: repo.dir, env,
        stdin: { tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, rel) } },
      });
      expect(res.code, `${rel} edit should be allowed post-D140`).toBe(0);
    }
  });

  // @spec: docs/spec/BUG_PREVENTION.md "CODEOWNERS on `.github/**` and `.claude/**`"
  it("CODEOWNERS records ownership of .github/** and .claude/**; branch protection + reviewer enforce (CC-30)", () => {
    const codeowners = readFileSync(path.join(ROOT, "CODEOWNERS"), "utf8");
    expect(codeowners).toMatch(/\.github\//);
    expect(codeowners).toMatch(/\.claude\//);
  });
});
