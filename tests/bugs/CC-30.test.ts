// CC-30: the agent cannot modify CI/tooling to get green. After the rails-locked
// tag, the PreToolUse hook blocks edits to .github/ and tooling/.
import { afterEach, describe, expect, it } from "vitest";
import path from "node:path";
import { makeTempRepo, runHook, type TempRepo } from "../support/helpers";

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

describe("CC-30 CI/tooling lock after rails-locked", () => {
  it("blocks editing a workflow after rails-locked", () => {
    repo = lockedRepo();
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: {
        tool_name: "Edit",
        tool_input: { file_path: path.join(repo.dir, ".github/workflows/ci.yml") },
      },
    });
    expect(res.code).toBe(2);
  });

  it("blocks editing tooling after rails-locked", () => {
    repo = lockedRepo();
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: {
        tool_name: "Edit",
        tool_input: { file_path: path.join(repo.dir, "tooling/verify.mjs") },
      },
    });
    expect(res.code).toBe(2);
  });
});
