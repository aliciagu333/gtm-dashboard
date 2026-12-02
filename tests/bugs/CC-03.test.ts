// CC-03: committed tests cannot be edited to make code pass (PreToolUse lock).
import { afterEach, describe, expect, it } from "vitest";
import path from "node:path";
import { makeTempRepo, runHook, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

describe("CC-03 locked-test edit block", () => {
  it("blocks an Edit to a committed acceptance test", () => {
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
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/locked|BR-1/i);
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
