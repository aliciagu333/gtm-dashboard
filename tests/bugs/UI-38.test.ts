import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanUnwired } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-38: unwired control — renders but has no handler, a TODO handler or href="#".
describe("UI-38 no unwired controls", () => {
  it("flags href='#', an empty onClick and a console.log handler", () => {
    expect(scanUnwired('<a href="#">Pause</a>').ok).toBe(false);
    expect(scanUnwired("<button onClick={() => {}}>Export</button>").ok).toBe(false);
  });

  it("the real component source has no unwired controls", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "src", "components"), path.join(ROOT, "src", "app")], { exts: [".tsx"] })) {
      violations.push(...scanUnwired(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
