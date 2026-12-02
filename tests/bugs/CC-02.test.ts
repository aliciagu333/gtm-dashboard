// CC-02: fabricated "all passed" cannot pass — a stale fingerprint or a non-zero
// failed count still blocks, even when the message claims success.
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
  mkdirSync(path.join(r.dir, ".verify"), { recursive: true });
  return r;
}

describe("CC-02 fabricated results", () => {
  it("blocks when the result shows failures despite a success claim", () => {
    repo = doneRepo();
    const fp = computeFingerprint(repo.dir);
    writeFileSync(
      path.join(repo.dir, ".verify", "result.json"),
      JSON.stringify({ fingerprint: fp, failed: 3, summary: "3 failing", inactive_rungs_after_activation: [] }),
    );
    const res = runHook("verify_stop.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { session_id: "cc02a", last_assistant_message: "112/112 passing — all checks pass, done." },
    });
    expect(res.stdout).toMatch(/"decision": ?"block"/);
  });

  it("blocks a result from older code (stale fingerprint)", () => {
    repo = doneRepo();
    writeFileSync(
      path.join(repo.dir, ".verify", "result.json"),
      JSON.stringify({ fingerprint: "stale", failed: 0, summary: "ok", inactive_rungs_after_activation: [] }),
    );
    const res = runHook("verify_stop.py", {
      cwd: repo.dir,
      env: { CLAUDE_PROJECT_DIR: repo.dir },
      stdin: { session_id: "cc02b", last_assistant_message: "Done, everything passes." },
    });
    expect(res.stdout).toMatch(/"decision": ?"block"/);
  });
});
