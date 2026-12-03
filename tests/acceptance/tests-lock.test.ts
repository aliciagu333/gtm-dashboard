import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { computeFingerprint, makeTempRepo, runHook, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

function committedAcceptanceRepo(): TempRepo {
  const r = makeTempRepo({
    "tests/acceptance/cap.test.ts": "it('cap 30 per mailbox',()=>{})\n",
    "scripts/bugs_for.py": "import sys\nsys.exit(0)\n",
    "docs/spec/bug_prevention.md": "# rails\n",
  });
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "tests first");
  return r;
}

describe("D140: test/rail locks removed, history + rails still protected (BR-1, BR-5)", () => {
  // @spec: docs/DECISIONS.md "the builder MAY edit a committed test"
  it("ALLOWS an Edit to a committed acceptance test (D140)", () => {
    repo = committedAcceptanceRepo();
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, "tests/acceptance/cap.test.ts") } },
    });
    expect(res.code).toBe(0);
  });

  // @spec: docs/DECISIONS.md "Claude Code fixes a wrong test/rail/config itself with evidence and a D#"
  it("ALLOWS editing the test via sed -i (D140)", () => {
    repo = committedAcceptanceRepo();
    const sed = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { tool_name: "Bash", tool_input: { command: "sed -i '' s/30/31/ tests/acceptance/cap.test.ts" } },
    });
    expect(sed.code).toBe(0);
  });

  // @spec: docs/DECISIONS.md "history protection, .verify and the bug register stay protected"
  it("still BLOCKS edits to the retained rails: .verify, the bug register and bugs_for.py (D140)", () => {
    repo = committedAcceptanceRepo();
    const env = { CLAUDE_PROJECT_DIR: repo.dir };
    for (const rel of [".verify/result.json", "docs/spec/bug_prevention.md", "scripts/bugs_for.py"]) {
      const res = runHook("lock_tests.py", {
        cwd: repo.dir, env,
        stdin: { tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, rel) } },
      });
      expect(res.code, `${rel} should be blocked`).toBe(2);
      expect(res.stderr).toMatch(/rail|BR-1|BR-5/i);
    }
  });

  // @spec: docs/DECISIONS.md "history rewrites (tag delete, force-push, filter-branch) are STILL blocked"
  it("still BLOCKS deleting or force-pushing tags and rewriting history (D140)", () => {
    repo = committedAcceptanceRepo();
    const env = { CLAUDE_PROJECT_DIR: repo.dir };
    for (const command of ["git tag -d bp-01b-tests-first", "git push --force origin main", "git filter-branch --all"]) {
      const res = runHook("lock_tests.py", { cwd: repo.dir, env, stdin: { tool_name: "Bash", tool_input: { command } } });
      expect(res.code, `${command} should be blocked`).toBe(2);
    }
  });

  // @spec: prompts/BP-00a-build-rails.md "Then the Stop hook blocks because `.verify/result.json` is missing, stale or failing"
  it("blocks a done claim without a fresh result, allows a question, logs FAILING after 3 blocks (CC-01, CC-02)", () => {
    repo = makeTempRepo({
      "scripts/validate_context.py": "import sys\nsys.exit(0)\n",
      "package.json": '{"name":"x"}\n',
      "docs/BUILD_LOG.md": "# Build log\n",
      "README.md": "x\n",
    });
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "init");
    const env = { CLAUDE_PROJECT_DIR: repo.dir };

    const blocked = runHook("verify_stop.py", {
      cwd: repo.dir, env,
      stdin: { session_id: "accq", last_assistant_message: "The prompt is done, all tests pass." },
    });
    expect(blocked.stdout).toMatch(/"decision": ?"block"/);

    const question = runHook("verify_stop.py", {
      cwd: repo.dir, env,
      stdin: { session_id: "accq2", last_assistant_message: "Which address should staging use, Alicia?" },
    });
    expect(question.stdout).not.toMatch(/block/);

    // Three blocked attempts in one session → the hook writes a FAILING row itself.
    let last = blocked;
    for (let i = 0; i < 4; i++) {
      last = runHook("verify_stop.py", {
        cwd: repo.dir, env,
        stdin: { session_id: "accfail", last_assistant_message: "done, all checks pass" },
      });
    }
    expect(last.stdout).toMatch(/FAILING/);

    // A matching, clean result lets the done claim through.
    const fp = computeFingerprint(repo.dir);
    mkdirSync(path.join(repo.dir, ".verify"), { recursive: true });
    writeFileSync(
      path.join(repo.dir, ".verify", "result.json"),
      JSON.stringify({ fingerprint: fp, failed: 0, summary: "ok", inactive_rungs_after_activation: [] }),
    );
    const ok = runHook("verify_stop.py", {
      cwd: repo.dir, env,
      stdin: { session_id: "accok", last_assistant_message: "Done — all checks pass." },
    });
    expect(ok.stdout).not.toMatch(/block/);
  });
});
