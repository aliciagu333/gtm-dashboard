import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { computeFingerprint, makeTempRepo, runHook, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

function committedAcceptanceRepo(): TempRepo {
  const r = makeTempRepo({ "tests/acceptance/cap.test.ts": "it('cap 30 per mailbox',()=>{})\n" });
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "tests first");
  return r;
}

describe("BR-1 locked tests + BR-5 stop hook", () => {
  // @spec: prompts/BP-00a-build-rails.md "When Claude Code tries to edit it Then the PreToolUse hook blocks the edit"
  it("blocks an Edit to a committed acceptance test (CC-03)", () => {
    repo = committedAcceptanceRepo();
    const res = runHook("lock_tests.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, "tests/acceptance/cap.test.ts") } },
    });
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/BR-1|locked/i);
  });

  // @spec: prompts/BP-00a-build-rails.md "Given the same edit attempted with `sed -i`, with different letter case, or through a symlink"
  it("blocks the edit via sed -i, different case, and a symlink (CC-03)", () => {
    repo = committedAcceptanceRepo();
    const env = { CLAUDE_PROJECT_DIR: repo.dir };
    const sed = runHook("lock_tests.py", {
      cwd: repo.dir,
      env,
      stdin: { tool_name: "Bash", tool_input: { command: "sed -i '' s/30/31/ tests/acceptance/cap.test.ts" } },
    });
    expect(sed.code).toBe(2);

    const upper = runHook("lock_tests.py", {
      cwd: repo.dir,
      env,
      stdin: { tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, "tests/acceptance/CAP.test.ts") } },
    });
    expect(upper.code).toBe(2);

    const link = path.join(repo.dir, "sneaky-link.ts");
    symlinkSync(path.join(repo.dir, "tests/acceptance/cap.test.ts"), link);
    const sym = runHook("lock_tests.py", {
      cwd: repo.dir,
      env,
      stdin: { tool_name: "Edit", tool_input: { file_path: link } },
    });
    expect(sym.code).toBe(2);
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
    for (let i = 0; i < 3; i++) {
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
