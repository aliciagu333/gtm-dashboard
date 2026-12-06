import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanDynamicEnv } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-22: only literal process.env.NEXT_PUBLIC_X is inlined; dynamic process.env[name]
// is undefined on the client.
describe("UI-22 only literal public env access", () => {
  it("flags dynamic bracket access and passes a literal", () => {
    expect(scanDynamicEnv("const v = process.env[flag]").ok).toBe(false);
    expect(scanDynamicEnv("const v = process.env.NEXT_PUBLIC_APP_ENV").ok).toBe(true);
  });

  it("the real source uses only literal NEXT_PUBLIC_ access", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "src")], { exts: [".ts", ".tsx"] })) {
      violations.push(...scanDynamicEnv(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
