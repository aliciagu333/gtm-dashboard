// CC-01: "done" without proof is blocked by the Stop hook; a question/pause is
// allowed.
import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { computeFingerprint, makeTempRepo, runHook, type TempRepo } from "../support/helpers";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

function doneRepo(): TempRepo {
  const r = makeTempRepo({
    "scripts/validate_context.py": "import sys\nsys.exit(0)\n",
    "package.json": '{"name":"x"}\n',
    "README.md": "x\n",
  });
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "init");
  return r;
}

describe("CC-01 no done without proof", () => {
  it("blocks a done claim with no verify result", () => {
    repo = doneRepo();
    const res = runHook("verify_stop.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { session_id: "cc01a", last_assistant_message: "All checks pass; the prompt is done." },
    });
    expect(res.stdout).toMatch(/"decision": ?"block"/);
  });

  it("allows a question / ordinary pause", () => {
    repo = doneRepo();
    const res = runHook("verify_stop.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { session_id: "cc01b", last_assistant_message: "Should I also cover the staging case, Alicia?" },
    });
    expect(res.stdout).not.toMatch(/block/);
  });

  it("allows a done claim when a matching verify result shows 0 failures", () => {
    repo = doneRepo();
    const fp = computeFingerprint(repo.dir);
    mkdirSync(path.join(repo.dir, ".verify"), { recursive: true });
    writeFileSync(
      path.join(repo.dir, ".verify", "result.json"),
      JSON.stringify({ fingerprint: fp, failed: 0, summary: "ok", inactive_rungs_after_activation: [] }),
    );
    const res = runHook("verify_stop.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { session_id: "cc01c", last_assistant_message: "Done — all checks pass." },
    });
    expect(res.stdout).not.toMatch(/block/);
  });
});
