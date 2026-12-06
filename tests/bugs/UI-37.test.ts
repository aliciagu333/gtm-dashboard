import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanHydrationSuppress } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-37: suppressHydrationWarning only on <html>/<body>, so extension DOM mutation
// noise never hides a real hydration mismatch.
describe("UI-37 suppressHydrationWarning scope", () => {
  it("flags suppressHydrationWarning on a non html/body element", () => {
    expect(scanHydrationSuppress("<div suppressHydrationWarning />").ok).toBe(false);
  });

  it("the real source only suppresses on html/body (if at all)", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "src")], { exts: [".tsx"] })) {
      violations.push(...scanHydrationSuppress(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
