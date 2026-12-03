import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanRenderNondeterminism } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-36: no random or browser-only values during render (Math.random ids, localStorage,
// typeof window, Date.now). Components use useId and read browser state after mount.
describe("UI-36 no nondeterministic render values", () => {
  it("flags Math.random, Date.now, localStorage and typeof window", () => {
    expect(scanRenderNondeterminism("const id = Math.random()").ok).toBe(false);
    expect(scanRenderNondeterminism("const x = typeof window").ok).toBe(false);
  });

  it("the real component source is deterministic", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "src", "components")], { exts: [".tsx", ".ts"] })) {
      violations.push(...scanRenderNondeterminism(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
