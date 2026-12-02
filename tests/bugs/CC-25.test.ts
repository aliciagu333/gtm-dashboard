// CC-25: time must come from src/lib/clock; Date.now()/new Date() elsewhere in src
// is banned by lint (and tests run with retries:0).
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fixture, ROOT } from "../support/helpers";

function eslint(target: string) {
  return spawnSync("pnpm", ["exec", "eslint", "--no-ignore", target], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("CC-25 clock injection", () => {
  it("flags Date.now() and new Date() outside the clock module", () => {
    const res = eslint(fixture("clock-misuse.ts"));
    expect(res.status).not.toBe(0);
    expect((res.stdout ?? "") + (res.stderr ?? "")).toMatch(/clock|Date/i);
  });

  it("allows the clock module itself", () => {
    const res = eslint(path.join(ROOT, "src", "lib", "clock.ts"));
    expect(res.status, (res.stdout ?? "") + (res.stderr ?? "")).toBe(0);
  });

  it("runs unit tests with no retries", () => {
    const cfg = readFileSync(path.join(ROOT, "vitest.config.ts"), "utf8");
    expect(cfg).toMatch(/retry:\s*0/);
  });
});
