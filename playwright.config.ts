import { defineConfig, devices } from "@playwright/test";

/**
 * E2E runs on three engines (CC-35): Chromium, WebKit and Firefox. A failure on
 * any one fails the build. Tests run against the production static build served
 * from `out/` (so console errors / hydration warnings are real — rail BR-4; the
 * gate logic is tooling/checks/e2e-gate.mjs). The e2e rung activates at BP-01b.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  // Only Playwright specs — the control-inventory *.test.ts under tests/e2e is a Vitest
  // rung, not a Playwright test (UI-80/UI-88).
  testMatch: "**/*.spec.ts",
  // D202: specs left out of this run (tests/ci-exclusions.json), set by tooling/ci-shards.mjs.
  testIgnore: process.env.PW_TEST_IGNORE ? process.env.PW_TEST_IGNORE.split(",") : undefined,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: ".verify/junit/e2e.xml" }]] : "list",
  use: {
    baseURL: "http://localhost:4319",
    trace: "retain-on-failure",
    // UI-86: force reduced motion so transitions never flake a deterministic e2e run.
    reducedMotion: "reduce",
  },
  webServer: {
    command: "node tooling/serve-out.mjs 4319",
    url: "http://localhost:4319",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // D206: the database now runs in a worker shared by all tabs, which adds a little to every
    // query; the longest journey test (five page loads) went from 28 s to 35 s locally in Firefox.
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, timeout: 60_000 },
    // D358: WebKit opens the IndexedDB-backed e2e database slowly (11-17 s on a loaded runner),
    // and a test that reloads opens it more than once, so it gets a longer per-test budget.
    { name: "webkit", use: { ...devices["Desktop Safari"] }, timeout: 90_000 },
  ],
});
