# Build changes log
> Purpose: every process change since 2026-12-06, with "if a bug looks like X, check Y", so a bug can be traced to the change that may have caused it · Load: warm (open when a CI, test or merge problem looks odd) · Updated: 2026-12-07 · Format: STANDARDS.md §1 · Decisions: D157, D177, D184, D186, D187, D195, D196, D197, D198, D199, D200, D201, D202

Newest rules win. Product code and safety rules (docs/spec/GUARDRAILS_CODE.md) were never weakened by any change below; Tier 1 keeps every safeguard.

| D# | Date | What changed | If a bug looks like this, check this |
|---|---|---|---|
| D157 | 12-06 | Build runs as parallel lanes (builder, tests-ahead, pre-flight, QA, fixers); queue in docs/build_queue.json; each prompt on branch `bp-NN` | Two threads edited one branch or one file: check the lane owner on the GitHub issue; merge main, never rebase |
| D177 | 12-06 | Each build PR writes docs/build-log/BP-NN.md and never edits BUILD_LOG/STATUS; fixed D# blocks per prompt; a docs thread folds logs in | A rung looks "not applicable" right after a merge: the fold-in has not run (`passingBpsFromBuildLog` reads both places). A D# clash: take the next free number outside every block |
| D184 | 12-06 | Contract-first order: `starts_after` / `merges_after` in build_queue.json; contracts + fakes + conformance suites in `src/lib/contracts/` and `tests/support/contracts/` | A prompt works against a fake but fails with the real module: run the conformance suite against the real module (`tests/unit/contracts/<name>.real.test.ts`) |
| D186 / D187 | 12-06 | CI shards e2e (per engine) and mutation; gates keep the 4 required check names; docs-only changes skip heavy shards; pnpm and Playwright caches | A required check "skipped" counts as passing: gates use `if: !cancelled()`. A cache hit with stale results: key is lockfile / Playwright version |
| D195 | 12-07 | Every long CI job has `timeout-minutes` (mutation shards 90) | A main run queued for hours: look for a hung job without a time limit |
| D196 | 12-07 | Stryker runs vitest in forked processes (`pool: forks`) | V8 crash `jit_page.has_value()` in mutation: pool setting reverted |
| D197 | 12-07 | Two-tier testing: Tier 1 keeps tests-first, contract rows, per-control e2e, mutation; Tier 2 gets tests with the code plus the founder-journey e2e | A Tier 2 bug in sending, data or money: promote it to Tier 1 (docs/TESTING_TIERS.md "Promotion") and add the missing test |
| D198 | 12-07 | Staging deploys on every merge; QA runs the journey on staging; bugs graded S1/S2/S3 | A bug seen only on the live site: check the staging deploy log and `public/status.json` |
| D199 | 12-07 | Mutation in 8 shards | A shard times out: file split is by size in `tooling/ci-shards.mjs` |
| D200 | 12-07 | Lean build mode: ~800-word prompts, medium effort, rare cases in docs/HARDENING_BACKLOG.md, no local 3-browser e2e, draft PRs | A founder hits a rare case a prompt used to cover: look in HARDENING_BACKLOG.md for the cut item |
| D201 | 12-07 | PRs run scoped tests (`vitest --changed`, journey + changed specs) | A regression the PR run could not see: main's full run catches it; widen the scope map in `prScope` (tooling/ci-shards.mjs) |
| D202 | 12-07 | Finish-today CI (this plan): a PR run is the ladder, the founder journey on 3 browsers (1 shard each) and the gates (about 3 busy jobs at a time); every vitest suite uses `--changed` unless the change is broad (Tier 1 file, shared helper, config, CI); mutation never runs on a PR or push, only by hand on main (Actions > CI > Run workflow, three times a day); tests that need an unmerged provider are excluded on PRs and run on main once the provider passes (`tests/ci-exclusions.json`); flaky non-Tier-1 tests can be quarantined with an issue labeled `quarantine`; production deploy paused (`tooling/ops/production-deploy.json`), staging keeps deploying | Mutation score dropped: S1, find the merge since the last manual run. A test that never runs: check `tests/ci-exclusions.json`. A PR was green but main is red: re-run the batch's PRs alone, revert the culprit. Production not updating: the switch file is still `false` |
| D204 | 12-07 | The core ladder part keeps each rung's `scoped` flag, so the CI merge step accepts a scoped rung that selected 0 tests | A scoped PR fails with "inactive rungs after activation" while every rung is green: check `rungRecord` in tooling/verify.mjs |

## Merging in batches (D202)
Merge 3 to 5 green PRs together so main runs once per batch. If main goes red, re-run the batch's PRs one at a time to find the culprit, revert it, and continue. A red main stops merges until fixed.

## Quarantine (D202)
A flaky test outside Tier 1 may be listed in `tests/ci-exclusions.json` under `quarantine` with the number of an open GitHub issue labeled `quarantine`. It is left out of every run until the issue is closed and the entry removed. A Tier 1 test can never be quarantined: `checkExclusions` fails the build (a unit test covers it).
