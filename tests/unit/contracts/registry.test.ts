// The contract registry (D184, docs/DEPENDENCY_AUDIT.md "Contracts"): every contract has its
// types, a fake conformance test and a known home and consumers; once its home prompt has
// started building the real module (a realModules file exists) or is logged passing, the
// real module's conformance test must exist too, so no contract can drift from its real code.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { CONTRACTS } from "@/lib/contracts/registry";
import { passingBpsFromBuildLog } from "../../../tooling/checks/bug-presence.mjs";

const plan = readFileSync("docs/BUILD_PLAN.md", "utf8");
const inPlan = (bp: string) => new RegExp(`^\\| ${bp} \\|`, "m").test(plan);
// Read BUILD_LOG exactly as verify.mjs does (tooling/checks/bug-presence.mjs).
const passingBps: string[] = passingBpsFromBuildLog(process.cwd());
const passing = (bp: string) => passingBps.includes(bp);

describe("contract registry", () => {
  it("lists each contract once, with its types file, a fake conformance test, and prompts from the build plan", () => {
    expect(CONTRACTS.length).toBeGreaterThan(0);
    expect(new Set(CONTRACTS.map((c) => c.name)).size).toBe(CONTRACTS.length);
    for (const c of CONTRACTS) {
      expect({ c: c.name, types: existsSync(`src/lib/contracts/${c.file}.ts`) }).toEqual({ c: c.name, types: true });
      const fakeTest = [`tests/unit/contracts/${c.name}.test.ts`, `tests/unit/contracts/${c.file}.test.ts`].some((f) => existsSync(f));
      expect({ c: c.name, fakeTest }).toEqual({ c: c.name, fakeTest: true });
      expect({ c: c.name, home: inPlan(c.home) }).toEqual({ c: c.name, home: true });
      for (const bp of c.consumers) expect({ c: c.name, consumer: bp, inPlan: inPlan(bp) }).toEqual({ c: c.name, consumer: bp, inPlan: true });
      expect(c.consumers).not.toContain(c.home);
    }
  });

  it("a contract whose real module exists, or whose home prompt is logged passing, has its real conformance test", () => {
    for (const c of CONTRACTS) {
      const started = c.realModules.some((m) => existsSync(m)) || passing(c.home);
      if (!started) continue;
      expect({ c: c.name, realTest: existsSync(`tests/unit/contracts/${c.name}.real.test.ts`) }).toEqual({ c: c.name, realTest: true });
    }
  });
});
