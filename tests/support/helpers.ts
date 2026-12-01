import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
export const FIXTURES = path.join(ROOT, "tooling", "rail-fixtures");

export function fixture(...p: string[]): string {
  return path.join(FIXTURES, ...p);
}

/** Compute the code fingerprint of a repo the same way the Stop hook does. */
export function computeFingerprint(dir: string): string {
  const res = spawnSync(
    "python3",
    [path.join(ROOT, ".claude", "hooks", "fingerprint.py")],
    { env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, encoding: "utf8" },
  );
  return (res.stdout ?? "").trim();
}

/** Run a .claude PreToolUse/Stop hook with JSON stdin; return exit code + output. */
export function runHook(
  name: string,
  opts: { stdin?: unknown; env?: Record<string, string>; cwd?: string } = {},
): { code: number | null; stdout: string; stderr: string } {
  const res = spawnSync("python3", [path.join(ROOT, ".claude", "hooks", name)], {
    input:
      typeof opts.stdin === "string"
        ? opts.stdin
        : JSON.stringify(opts.stdin ?? {}),
    env: { ...process.env, ...(opts.env ?? {}) },
    cwd: opts.cwd ?? ROOT,
    encoding: "utf8",
  });
  return { code: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

/** A throwaway git repo for exercising the hooks in isolation. */
export interface TempRepo {
  dir: string;
  write(rel: string, contents: string): string;
  git(...args: string[]): void;
  cleanup(): void;
}

export function makeTempRepo(
  files: Record<string, string> = {},
): TempRepo {
  const dir = mkdtempSync(path.join(tmpdir(), "gtm-hook-"));
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  };
  const write = (rel: string, contents: string) => {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, contents);
    return full;
  };
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  for (const [rel, contents] of Object.entries(files)) write(rel, contents);
  return {
    dir,
    write,
    git,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
