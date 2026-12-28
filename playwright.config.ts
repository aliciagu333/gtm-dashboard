import { defineConfig, devices } from "@playwright/test";

/**
 * E2E runs on three engines (CC-35): Chromium, WebKit and Firefox. A failure on
 * any one fails the build. Tests run against the production static build served
 * from `out/` (so console errors / hydration warnings are real — rail BR-4; the
 * gate logic is tooling/checks/e2e-gate.mjs). The e2e rung activates at BP-01b.
 */
export default defineConfig({
  // tests/e2e plus the BP-13b data-safety drills in tests/drills (CC-35, D482), on all three engines.
  testDir: "./tests",
  // Only Playwright specs — the control-inventory *.test.ts under tests/e2e is a Vitest
  // rung, not a Playwright test (UI-80/UI-88).
  testMatch: ["e2e/**/*.spec.ts", "drills/**/*.spec.ts"],
  // D202: specs left out of this run (tests/ci-exclusions.json), set by tooling/ci-shards.mjs.
  testIgnore: process.env.PW_TEST_IGNORE ? process.env.PW_TEST_IGNORE.split(",") : undefined,
  fullyParallel: true,
  // D237: on CI one test at a time per runner. With two workers on a 4-core runner, early clicks
  // and slow card renders failed a different test on most main runs (D229-D235); runs are split
  // into more shards instead (ci.yml E2E_SHARDS).
  workers: process.env.CI ? 1 : undefined,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: ".verify/junit/e2e.xml" }]] : "list",
  use: {
    // D276: LIVE_URL runs the live-path specs against a deployed site (live-check.yml).
    baseURL: process.env.LIVE_URL || "http://localhost:4319",
    trace: "retain-on-failure",
    // UI-86: force reduced motion so transitions never flake a deterministic e2e run.
    reducedMotion: "reduce",
  },
  webServer: process.env.LIVE_URL ? undefined : {
    command: "node tooling/serve-out.mjs 4319",
    url: "http://localhost:4319",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // D207: on loaded CI runners Firefox's Settings/Gmail and journey tests run close to 30 s
    // (31.6 s seen) and then time out with no wrong behaviour; they get a 60 s per-test budget.
    // D229: on the same loaded runners single UI updates after a click (Copied, "2 added", an
    // enrich write) took over the 5 s default wait (main runs 49731273175, 49733105966) and pass
    // locally 3 of 3; Firefox assertions wait up to 15 s. Every assertion stays as written.
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, timeout: 60_000, expect: { timeout: 15_000 } },
    // D358: WebKit opens the IndexedDB-backed e2e database slowly (11-17 s on a loaded runner),
    // and a test that reloads opens it more than once, so it gets a longer per-test budget.
    // D235: as D229 for Firefox; WebKit's reply card took over 5 s to follow its alert click while
    // the reply processing was still running (main run 49819246231).
    { name: "webkit", use: { ...devices["Desktop Safari"] }, timeout: 90_000, expect: { timeout: 15_000 } },
  ],
});
