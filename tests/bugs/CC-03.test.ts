// CC-03: tests must not be quietly edited to make code pass. D140 (Alicia, M107/M110)
// removed the PreToolUse test-lock so the builder can fix a genuinely wrong test itself
// (recording a D#); the guard against gaming is now server-side — branch-protection
// required checks + the reviewer agent. CODEOWNERS records ownership of the test dirs;
// its "require review from code owners" gate is intentionally OFF (one owner would
// deadlock; see CODEOWNERS header), so it is a record, not an enforcing gate (D140).
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeTempRepo, runHook, ROOT, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

describe("CC-03 test-change guard after D140", () => {
  // @spec: docs/DECISIONS.md "the builder MAY edit a committed test"
  it("the PreToolUse hook no longer blocks an Edit to a committed acceptance test (D140)", () => {
    repo = makeTempRepo({ "tests/acceptance/cap.test.ts": "it('cap 30',()=>{})\n" });
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "tests first");
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: {
        tool_name: "Edit",
        tool_input: { file_path: path.join(repo.dir, "tests/acceptance/cap.test.ts") },
      },
    });
    expect(res.code).toBe(0);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "CODEOWNERS on test dirs"
  it("CODEOWNERS records ownership of the test dirs; branch protection + reviewer enforce (CC-03)", () => {
    const codeowners = readFileSync(path.join(ROOT, "CODEOWNERS"), "utf8");
    expect(codeowners).toMatch(/tests\/\*\*/);
  });

  it("allows creating a brand-new (uncommitted) test file", () => {
    repo = makeTempRepo({ "README.md": "x\n" });
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "init");
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: {
        tool_name: "Write",
        tool_input: { file_path: path.join(repo.dir, "tests/acceptance/new.test.ts") },
      },
    });
    expect(res.code).toBe(0);
  });
});
