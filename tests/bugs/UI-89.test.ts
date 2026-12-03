import path from "node:path";
import { describe, expect, it } from "vitest";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-89: never mock our own app in e2e (that hides contract drift). page.route may only
// intercept third parties, never our own origin / localhost.
describe("UI-89 no self-mocking in e2e", () => {
  it("no e2e spec routes our own origin", () => {
    const bad: string[] = [];
    for (const f of walk([path.join(ROOT, "tests", "e2e")], { exts: [".spec.ts"] })) {
      const t = read(f);
      for (const m of t.matchAll(/page\.route\(\s*["'`]([^"'`]+)["'`]/g)) {
        if (/localhost|\*\*\/\*$|^\/\//.test(m[1]) || m[1] === "**/*") bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
  });
});
