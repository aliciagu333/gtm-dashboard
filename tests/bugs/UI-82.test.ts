import path from "node:path";
import { describe, expect, it } from "vitest";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-82: a control test must assert the effect, not just the UI. The reversible demo
// action's e2e proves a persisted change (an audit row), not only the toast.
describe("UI-82 tests assert effects, not just UI", () => {
  it("an e2e spec exercises GALLERY.demo_reversible and asserts an audit/db effect", () => {
    let found = false;
    for (const f of walk([path.join(ROOT, "tests", "e2e")], { exts: [".spec.ts"] })) {
      const t = read(f);
      if (t.includes("GALLERY.demo_reversible") && /audit|activity/i.test(t)) found = true;
    }
    expect(found).toBe(true);
  });
});
