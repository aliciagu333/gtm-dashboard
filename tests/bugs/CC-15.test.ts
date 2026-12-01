// CC-15: outdated/deprecated API imports (from training data) are banned by lint.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { fixture, ROOT } from "../support/helpers";

function eslint(target: string) {
  return spawnSync("pnpm", ["exec", "eslint", "--no-ignore", target], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("CC-15 deprecated-import ban", () => {
  it("flags a deprecated @supabase/auth-helpers-nextjs import", () => {
    const res = eslint(fixture("deprecated-import.ts"));
    expect(res.status).not.toBe(0);
    expect((res.stdout ?? "") + (res.stderr ?? "")).toMatch(/auth-helpers|restricted|deprecat/i);
  });
});
