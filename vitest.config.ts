import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const isCI = !!process.env.CI;

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.mts"],
    // e2e specs run under Playwright; db tests run under their own PGlite harness. Only
    // the Playwright *.spec.ts files are excluded — the control-inventory *.test.ts under
    // tests/e2e runs here (the control-inventory rung of verify:full, activated at BP-02).
    exclude: [
      "tests/e2e/**/*.spec.ts",
      "tests/db/**",
      "node_modules/**",
      "out/**",
      ".next/**",
      "tooling/rail-fixtures/**",
      // D202/D659: tests/ci-exclusions.json entries for this run, passed by the mutation runners
      // (Stryker reads this config, not verify's --exclude flags), so a needsProvider test never
      // fails Stryker's dry run before its provider merges.
      ...(process.env.VITEST_EXCLUDE ? process.env.VITEST_EXCLUDE.split(",") : []),
    ],
    // CC-26: a committed `.only` fails the run in CI.
    allowOnly: !isCI,
    // CC-25: no retries hiding flakiness.
    retry: 0,
    // D134 (approved by Alicia, M107): PGlite tests take ~1 s alone, up to ~7 s under
    // parallel load; 20 s is headroom, not a retry. A hung test still fails.
    testTimeout: 20000,
    reporters: isCI ? ["default", "junit"] : ["default"],
    outputFile: { junit: ".verify/junit/unit.xml" },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
