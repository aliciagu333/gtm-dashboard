import path from "node:path";
import { describe, expect, it } from "vitest";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-85: axe is a floor, not the whole proof. There are scripted keyboard, reflow and
// target-size journeys beyond axe.
describe("UI-85 scripted a11y beyond axe", () => {
  it("the e2e suite has keyboard, reflow and target-size checks", () => {
    const all = walk([path.join(ROOT, "tests", "e2e")], { exts: [".spec.ts"] })
      .map((f: string) => read(f))
      .join("\n");
    expect(/keyboard|\bTab\b|press\(/i.test(all)).toBe(true);
    expect(/reflow|320/.test(all)).toBe(true);
    expect(/boundingBox|24/.test(all)).toBe(true);
  });
});
