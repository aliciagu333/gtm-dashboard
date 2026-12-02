import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const isCI = !!process.env.CI;

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.mts"],
    // e2e runs under Playwright; db tests run under their own PGlite harness.
    exclude: [
      "tests/e2e/**",
      "tests/db/**",
      "node_modules/**",
      "out/**",
      ".next/**",
      "tooling/rail-fixtures/**",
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
