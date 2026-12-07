---
name: execute-build-prompt
description: Executes one numbered gtm-dashboard build prompt (prompts/BP-NN-*.md) end to end with validation gates, acceptance tests, evidence, and status updates. Use when the user says "run BP-03", "execute the next build prompt", "continue the build", or pastes a build prompt from the prompts folder. Do NOT use for planning, research, or editing the docs folder.
metadata:
  author: Alicia Gu
  version: 1.11.0
---
# Execute a build prompt

## CRITICAL
- Run exactly one build prompt per invocation. Contract-first order (D184, docs/DEPENDENCY_AUDIT.md): start it only when every `starts_after` item of its row in docs/build_queue.json is on main (a contract wave CT-n merged, or a prompt marked passing in docs/BUILD_LOG.md or docs/build-log/BP-NN.md, D177); merge it only when every `merges_after` prompt is passing and merged. A row without these fields waits for its "Depends on" prompt to be passing (BUILD_LOG.md or docs/build-log/BP-NN.md). When choosing what to start, a P6a prompt (`beta_ready: true`) comes before any P6b/P6c/P6d prompt (D185). If a condition is not met, stop and say so.
- Building before a provider merges: import contract types from `src/lib/contracts/`, use the fakes in `tests/support/contracts/` in unit tests, and keep the tests that need the provider's real code red until it merges; then `git merge origin/main` (never rebase).
- CLAUDE.md rules apply (drafts only, evidence for done, self-resolve errors).
- Commit and push branch `bp-NN` after each sub-step (tests first, each prompt step, each fix), so no work is lost if the session ends (D157).
- Read docs/BUILD_LESSONS.md before Step 2.
- Lean build mode (D200, Alicia 2026-12-07): goal is a dashboard that works with the common errors handled, not a one-shot perfect product. Effort medium by default; high only when the prompt's main work is Tier 1. If an unmerged prompt still says "Take your time", "Be ambitious", a tests-first tag for Tier 2, or contract KPIs for Tier 2, ignore those lines (D197, D200); when its rewrite PR merges, switch to the rewritten prompt (do not restart finished work). Never load docs/DECISIONS.md or docs/spec/BUG_PREVENTION.md whole: grep for the D#/row ids you need; of `bugs_for.py` output read only the Home and Also sections (the Standing rows are other prompts' rules that CI already tests). bugs_for.py itself is a protected rail (hook-locked), so it is not edited. Rare or extreme cases go to docs/HARDENING_BACKLOG.md, not into the build.

## Step 1: Load context
Make sure the working tree is clean, `main` is up to date (`git switch main && git pull`), then create and switch to branch `bp-NN` (D121; resume it if it already exists). Read docs/INDEX.md and docs/STATUS.md, the prompt's own row in docs/build_queue.json, then the build prompt file (skip the full BUILD_LOG.md; read only the logs of prompts it depends on). Write the prompt ID to `.verify/current_bp` (through `pnpm verify:set-bp BP-NN`). If `.verify/FAILING` names an earlier prompt, stop: that prompt must be fixed first.
Gate: you can state the prompt's Objective, Scope-Out list, and acceptance tests in one short paragraph.

## Step 2: Plan
List the files you will create or change and why. If anything in the prompt conflicts with docs/REQUIREMENTS.md or docs/DECISIONS.md, resolve it with the Resolution Loop (newer explicit requirement wins unless it breaks a safety rule) and record the D#.
Gate: plan covers every step and every acceptance test.

## Step 2b: Tests (two tiers, D197 — read docs/TESTING_TIERS.md)
First name the prompt's **Tier 1** areas (sending, approvals, opt-outs/suppression/footer/legal, AI key + untrusted-text quarantine, backup/restore/migrations/audit log/data rights, spending cap + cost reservation, action wrapper, roles/permissions, secret scanner, any GUARDRAILS_CODE rule). If it touches none, the whole prompt is Tier 2.

Run `python3 scripts/bugs_for.py BP-NN`. It prints Tier 1 rows ("needs a test") and Tier 2 rows ("reviewer checklist").

**Tier 1 (unchanged, tests before code):** write tests for every acceptance test of a Tier 1 area (each with an `@spec:` tag naming the prompt test or doc line), every Tier 1 interaction-contract row (with its state driver, acting through `act()` and asserting with `expectDb()` or `expectNoDataChange()`) and every printed Tier 1 bug row (tests/acceptance/, tests/e2e/, tests/bugs/<ID>.*, tests/db/). Generate the Tier 1 rows of tests/contracts/registry.json from the prompt's contract table (mark each `"tier": 1` unless its id prefix is already a Tier 1 prefix). Expected values come from the prompt and docs, never from running the new code. Run them: they must fail for the right reason, then commit them before any feature code. Record the tests-first commit hash in docs/build-log/BP-NN.md (cloud sessions cannot push tags).

**Tier 2:** no tests-first commit and no tag — write the tests with the code in the same PR: acceptance tests for the prompt's own tests, unit tests for real logic, and the new journey steps added to `tests/e2e/journey/founder-journey.spec.ts` (3 browsers). Tier 2 bug rows and Tier 2 controls need no test; the reviewer checks them from the printed list.

If the prompt is the home of an interface contract in `src/lib/contracts/registry.ts`, add `tests/unit/contracts/<name>.real.test.ts`, running that contract's conformance suite (`tests/support/contracts/`) against the real module (D184) — in the tests-first commit when the contract is Tier 1, otherwise with the code.

Edit a committed test later only if the test itself is wrong against the prompt/specs (never to fit the code); record the reason in a D# (D140).
Gate: every Tier 1 acceptance test, Tier 1 contract row and Tier 1 bug row has a failing test in the tests-first commit, and the prompt's journey steps are listed for Step 3.

## Step 3: Build
Follow the prompt's steps in order. Pass each step's validation gate before moving on.

## Step 4: Verify
While building run `pnpm verify:fast`. Before the PR run `pnpm verify:full` once and the commands in "Checks to run". Do not run the three-browser e2e locally: open the PR as a draft and CI's e2e (Chromium, Firefox, WebKit, about 2 minutes) is the cross-browser check (D200, replacing D149/D157's local run); a Chromium-only local e2e is fine for debugging. The control inventory must report 0 untested **Tier 1** controls (Tier 2 controls need none, D197); mutation score on the safety core must meet the threshold; the full regression of earlier prompts must pass. Never mock the module under test in an e2e test, never use .only/.skip, never catch-and-ignore errors to pass. If a check fails: read the error, research it, try a different fix, re-run. After 3 different approaches, switch to a fallback that still meets the requirement, and record it as a D# (type: resolution). Do not stop for Alicia (D200); only the cases in CLAUDE.md Autonomy need her.
Gate: all acceptance tests pass with evidence.

## Step 5: Record
Open the PR as a draft first (D201), then run the reviewer agent against the prompt while CI runs (parallel, not before opening the PR); mark the PR ready when both CI and the reviewer pass. Tell the reviewer which areas are Tier 1 (full checklist) and that the rest is Tier 2 (light review: correctness, scope, design tokens, WCAG basics — D197). Any reviewer gap about correctness or a requirement means the prompt is FAILING until fixed. Write the log row to its own file, `docs/build-log/BP-NN.md` (line 1 `# BP-NN build log`, line 2 `> Purpose: build record for BP-NN · Load: cold · Folded into BUILD_LOG.md after merge (D177)`, then the BUILD_LOG table header and one row: | BP-NN | date | tests-first commit hash (Tier 1; `none (tier 2)` if the prompt had no Tier 1 area) | pass/fail per test | evidence | open issues |). Do NOT edit docs/BUILD_LOG.md or docs/STATUS.md in a build PR: several builders run at once and those shared files caused rebase churn (D177); `pnpm verify` reads passing prompts from both places. Number every D# you add from the prompt's `d_block` in docs/build_queue.json (only if you run out, take the next free number outside every block). Set the prompt's row in docs/build_queue.json to `passing` (and the next one's to `in_progress` when it starts), and add one line to docs/BUILD_LESSONS.md for anything that would have saved time. Re-run `pnpm verify:full` as the very last step so the `.verify/result.json` fingerprint matches the final tree. git commit on branch `bp-NN`, `git push -u origin bp-NN --tags`, open the PR as a draft (a PR whose provider prompt is unmerged stays draft: mutation shards do not run until it merges), mark it ready only when the branch is final, wait for all 4 required checks (verify + e2e chromium/firefox/webkit; fix and push until green), then merge with a merge commit, never squash (D121, D140).

Local CLI: `gh pr create --fill`, `gh pr checks --watch`, `gh pr merge --merge`.
Cloud sessions (`gh pr ...` uses GraphQL and is blocked there; use REST via `gh api`):
- Open: `gh api repos/aliciagu333/gtm-dashboard/pulls -f head=bp-NN -f base=main -f title="BP-NN: <title>" -f body="<summary>"`
- Checks: `gh api "repos/aliciagu333/gtm-dashboard/commits/<head sha>/check-runs?per_page=100"` (all 4 required checks `conclusion: success`)
- Merge: `gh api -X PUT repos/aliciagu333/gtm-dashboard/pulls/<N>/merge -f merge_method=merge`
- Usage saver: wait for CI with one blocking call (`gh pr checks --watch` locally, a PR-activity subscription in cloud), never by polling; on a failure read only the failing step's last ~200 lines (`gh api repos/aliciagu333/gtm-dashboard/actions/jobs/<job id>/logs | tail -200`), never whole logs or full test reports.

## Fold-in (docs lane, once per 3 merged build PRs or every 2 hours, whichever comes first, D177/D201)
One docs thread, never a builder: on a branch from latest main, copy each new row from `docs/build-log/BP-NN.md` into docs/BUILD_LOG.md (same row, unchanged), rewrite docs/STATUS.md ("Now", "Next" from docs/build_queue.json, blockers, human tasks), keep the per-prompt files, run `python3 scripts/validate_context.py` and `pnpm verify:fast`, then open a docs-only PR and merge it under the Merging rule.

## Example
User says: "run BP-03a"
Actions: load context, confirm BP-02 passing, plan, build, run checks, log.
Result: BP-03a built, tests passing with pasted output, docs/build-log/BP-03a.md written.

## Troubleshooting
- Dependency not passing: do not START the prompt; tell the user which prompt to run or fix first. (A prompt already built before its `merges_after` provider merges is different: its PR stays draft, runs no mutation shards, and is marked ready after `git merge origin/main` once the provider is on main and `verify:full` is re-run.) Pre-flight threads fix only contradictions and blockers in prompts; they add no requirements (D200).
- Prompt is ambiguous: grep docs/REQUIREMENTS.md and docs/DECISIONS.md for the term first (never load them whole); resolve from them. Ask only if it is a pure preference.
- Tests flaky: run 3 times; report the pass rate, do not mark passing below 3 of 3.
- A test, rail or config seems wrong: check it against the prompt and specs; if it is wrong, fix it, record a D# with the evidence, and keep going. Never weaken a safety rule.
- Stop hook keeps blocking: fix the named failure; after 3 blocks it lets you stop, and the prompt must be logged as failing.
