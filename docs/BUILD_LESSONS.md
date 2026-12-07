# Build lessons
> Purpose: one line per lesson that would have saved build time; read before starting a build prompt · Load: warm · Updated: 2026-12-06 · Rule (D157): whenever something would have saved time, add one line here in the same PR

- Run e2e on all three browsers once before opening the PR (`CI=1 pnpm exec playwright test`); local Chromium-only runs missed Firefox/WebKit failures (D149, D131).
- Fake keys in tests must stay short (`sk-ant-api03-FAKE…`, under the 20-char run) or the public-repo secret scanner fails the build; build key-shaped strings with `join()` (D156, D147).
- No `Date.now()` or `new Date()` in tests or src outside `src/lib/clock`: use `Date.parse("…")` or fixed instants; only `tests/perf/**` is exempt (D153, D144).
- Fake clocks start in 1970: pass a realistic instant to anything that compares against real dates such as model retirement (D154).
- Re-run `pnpm verify:full` as the very last step before pushing, so the `.verify/result.json` fingerprint matches the final tree.
- A gitignored `.verify/FAILING` naming an already-merged prompt is a stale leftover: check BUILD_LOG, then ignore it (D136, D151).
- Every new verification rung needs a real executor that reports `testsRun > 0`, or `verify:full` fails "inactive rungs after activation" the moment its prompt activates it (D129, D130).
- The CI `verify` job runs e2e too, so it needs `playwright install --with-deps`; check both CI jobs when a rung first activates (D143).
- Disable action buttons until their manager is ready (`disabled={!ready}`), so clicks under load never silently no-op and Playwright auto-waits (D142).
- Firefox bypasses the service worker for `no-store` fetches, reports sub-pixel sizes (round before ≥24 px checks), and macOS WebKit does not focus a button on click (D149).
- Stryker needs `"plugins": ["@stryker-mutator/vitest-runner"]` under pnpm's isolated store (D139).
- PGlite tests take ~1 s alone but ~7 s under parallel load: keep vitest `testTimeout` at 20 s rather than adding retries (D134).
- New packages must be at least 14 days old (`minimumReleaseAge` 20160); pin to the newest same-major version past that age before the first CI run (D127).
- Before writing tests first, check committed tests and expected values against each other and the specs (DB-44 vs DB-107, off-by-one hook loop) so conflicting tests are caught before the code (D124, D134).
- Build UI by hand from `docs/design/tokens.css`; every new dependency costs a supply-chain review and first-load budget (200 KB), so lazy-load heavy modules with `import()` (D148).
- stylelint wants `media-feature-range-notation: prefix` to match the asserted `max-width` form (D146).
- A shared test helper type may be widened, but never an assertion; record any post-tag test change as a D# (D145, D155).
- Planning chat: add a message's ASK_LEDGER rows in the same turn it is logged, or the docs validator blocks (D125, D126).
- Stop-and-ask loops cost hours; checks take about a minute, so fix wrong tests/rails with evidence and a D# instead of stopping (D135, D140).
- Mutation scope must be widened in the same PR that adds a safety-core file, or the mutation rung keeps scoring only old code (D152).
- In cloud sessions `gh pr ...` (GraphQL) is blocked: open, check and merge PRs with `gh api` REST calls (D157).
- Anything backed by the browser database (backup chip, Settings) must await `waitForStorage(page)` before asserting; never guess a timeout (D166).
- Pre-flight: for every table or column a prompt writes, grep the Migrations lines for who creates it (BP-11 wrote sending_domains and BP-12a read workspaces.paused_at before any prompt made them, D440/D450); and for every test that says "live", check a cloud thread can run it without Alicia's key or account (D430).
- Parallel builders: write your log row to docs/build-log/BP-NN.md and number D#s from your prompt's d_block in build_queue.json; never edit BUILD_LOG/STATUS in a build PR (D177).
- Most "Depends on" lines were order, not need: start a prompt from its `starts_after` in docs/build_queue.json and build against `src/lib/contracts/` fakes; `tests/unit/contracts/dag.test.ts` proves every bug re-test's home still merges first (D184).
- A required check whose job is skipped counts as passing: any gate job after shards needs `if: ${{ !cancelled() }}` and must check the shards itself (D186).
- `actions/upload-artifact` v4.4+ skips hidden paths such as `.verify/` unless `include-hidden-files: true` (D186).
