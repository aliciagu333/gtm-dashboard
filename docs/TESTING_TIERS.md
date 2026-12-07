# Testing tiers
> Purpose: how much testing each change gets — Tier 1 (safety, unchanged) and Tier 2 (everything else) · Load: warm (read before writing tests for any prompt) · Updated: 2026-12-07 · Decisions: D197, D198

## Why
Measured on the prompts built so far, about 70% of each prompt's code was required tests (BP-03e: 6,163 lines, about 9 hours) while CI takes about 2 minutes. Test volume, not CI, was the bottleneck. Alicia's decision (2026-12-07, D197): keep every safeguard on the code that can send a message, lose or expose data, or spend money, and test everything else at a normal level.

Nothing in docs/spec/GUARDRAILS_CODE.md is weakened by this, and no check is removed from CI. Tier 2 changes the *amount* of test scaffolding around ordinary screens, not the rules.

## Tier 1 — the safety core (every current safeguard stays)
A change is Tier 1 if it touches any of these, in `src/` or in the database:

| Area | What it covers |
|---|---|
| Sending | the send gate (`canSend`), the outbox and send states, the Gmail send adapter, the sending lock/reservation, daily caps and ramp per mailbox and per domain, sequence pause and the kill switch |
| Approvals | Owner-only approval, account sequence approved once, every reply approved, gated bulk approve, replies never bulk |
| Compliance | opt-outs, suppression, the unsubscribe footer, region/legal gates |
| Keys and untrusted text | the AI key store, the no-send-tool rule for agents, the quarantined extractor (QX) for untrusted text |
| Data | backup and restore, migrations, the audit log, deletion and data rights |
| Money | the spending cap and cost reservation |
| Platform safety | the shared action wrapper, roles and permissions, the secret scanner |
| Guardrails | every rule in docs/spec/GUARDRAILS_CODE.md |

Tier 1 keeps, unchanged: tests written **before** the code, an acceptance test per prompt test with its `@spec:` tag, a bug test for every Tier 1 register row, an interaction-contract row plus an e2e test (screen **and** database) for every Tier 1 control, mutation testing on the safety core, and the full reviewer checklist.

## Tier 2 — everything else
Ordinary screens, layout, copy, navigation, charts, empty states, filters, settings that change nothing outside the browser, research and drafting quality, and internal refactors that touch no Tier 1 file.

| Was | From D197 on |
|---|---|
| Tests-first commit and `bp-NN-tests-first` tag before any feature code | No tests-first commit and no tag; tests are written with the code, in the same PR |
| A bug test for every register row the prompt homes | Tests only for Tier 1 rows (`Lane = tier1`); Tier 2 rows become a reviewer checklist item (`python3 scripts/bugs_for.py BP-NN` prints the two lists separately) |
| An interaction-contract row and a per-control e2e for every control; the control inventory must show 0 untested controls | Tier 1 controls only (registry `tier: 1` or a Tier 1 id prefix). No per-control e2e and no "0 untested controls" rule for Tier 2 controls |
| Per-screen e2e coverage grown prompt by prompt | One full founder-journey e2e (`tests/e2e/journey/founder-journey.spec.ts`) on all three browsers — sign in with fakes → onboarding → research → drafts → approval → reply — **extended by every prompt that adds a step to the journey** |
| Full reviewer checklist on everything | Light review for Tier 2: correctness, scope (nothing from the prompt's "Out" list), design tokens, WCAG basics |

Kept for every change, Tier 1 and Tier 2 alike: lint, typecheck, `pnpm build`, the secret scan and the other `checks` scanners, dependency and supply-chain checks, unit tests for real logic (never for a wrapper with no logic), the four required CI check names (`verify`, `e2e (chromium)`, `e2e (firefox)`, `e2e (webkit)`), the GitHub rulesets, and mutation testing on the Tier 1 safety core.

## How a tier is recorded
- **Bug register:** docs/spec/BUG_PREVENTION.md §4 has a `Lane` column per row, `tier1` or `tier2`. `python3 scripts/bugs_for.py BP-NN` prints Tier 1 rows under "needs a test" and Tier 2 rows under "reviewer checklist"; `--check` fails only on a missing Tier 1 test. Only an exact `tier2` makes a row Tier 2, and a Lane that is neither `tier1` nor `tier2` makes the script fail.
- **Controls (fail closed):** `tests/contracts/registry.json` has `tier2Patterns`, an allow-list of ordinary screen prefixes (today `SHELL`, `CMP`, `GALLERY`, `HELP`, `ASK`, `SETTINGS`, `SETUP`), and `tier1Patterns`, the Tier 1 exceptions inside them (`SETTINGS.cost/keys/defaults`, `SETUP.pace`/`SETTINGS.pace` because pace is the daily send volume, `SETUP.approver`, `SETUP.notice`, `SHELL.signout`, `SHELL.switcher`). A single control can carry `"tier": 1` or `"tier": 2`. **Every other id is Tier 1**, including any new prefix a later prompt adds (`DECK`, `REPLY`, `LI`, `KILL`, `REGION`, `STEP0` ...), so it needs a registry row and an `@ctl` e2e. Adding a Tier 2 pattern needs a D# and the reviewer's check. The control-inventory rung enforces this.
- **A prompt** states its Tier 1 areas in its plan; if a prompt touches no Tier 1 area, the whole prompt is Tier 2.

## What this overrides
(Prompts rewritten under lean build mode, D200, no longer carry these lines; the override below applies to any prompt not yet rewritten.) Every build prompt in prompts/ still opens with a "Tests first" step and asks for a bug test per register row and an e2e per control, because the prompts were written before D197. **D197 overrides those lines for Tier 2 work**, in every prompt not yet merged, including the ones being built: no tests-first commit or tag, no tag check in "Checks to run", no bug test for a `tier2` row, no contract row or per-control e2e for a Tier 2 control. Tier 1 steps in a prompt stay exactly as written. The prompt files are not edited, the way the browser-first amendments (D118) override the older spec text; a builder follows docs/TESTING_TIERS.md, CLAUDE.md "Definition of done" and the execute-build-prompt skill where they differ from the prompt.

A prompt already being built drops its unfinished Tier 2 test work rather than finishing it, and keeps any Tier 2 tests it has already written and passing (deleting a passing test buys nothing).

## Lean build mode (D200)
Prompts are rewritten to about 800 words (Objective, Must work with about 5-8 acceptance tests, Tier 1 rules verbatim, Out of scope, inline spec excerpts). Rewritten prompts carry no tests-first tag, "Take your time" or "Be ambitious" lines for Tier 2. Extreme cases live in docs/HARDENING_BACKLOG.md. Verification: `verify:fast` while building, `verify:full` once before the PR, CI's 3-browser e2e instead of a local one.

## Scoped PR runs (D201)
A PR runs the unit tests affected by its change (`vitest --changed`), the founder journey plus the e2e specs it changed, and mutation only when a mutate-set file (the Tier 1 safety core) changed. A change to shared helpers, config, tooling, CI, a Tier 1 test folder or a mutate-set file, or an unknown change list, runs everything. Main runs everything after every merge; a red main stops merges.

## Finish-today CI (D202)
A PR run is the ladder with `vitest --changed` on every suite (all suites in full when the change is broad: a Tier 1 file, a Tier 1 test folder, shared helpers, config, tooling or CI), the founder journey on 3 browsers, and the Tier 1 control specs when broad. Mutation never runs on a PR: it is a manual run on main (Actions > CI > Run workflow) on the Tier 1 core, three times a day while building, and a score drop is an S1 bug. A test that needs an unmerged prompt goes in `tests/ci-exclusions.json` under `needsProvider`: it never runs on a PR and runs on main once the provider is passing. A flaky non-Tier-1 test may be quarantined there with an open issue labeled `quarantine`; a Tier 1 test never. Merge 3-5 green PRs per batch. Details: docs/BUILD_CHANGES_LOG.md.

## Promotion (one-way)
A Tier 2 row, control or module moves to Tier 1 — with tests — as soon as it touches sending, data or money. That includes a bug found in it after release (see below). Nothing ever moves from Tier 1 to Tier 2.

## Deployment testing (D198)
1. Every merge to `main` auto-deploys to https://gtm-dashboard-staging.pages.dev (the `deploy` job in `.github/workflows/ci.yml`, which calls `deploy.yml` only after `verify` and all three `e2e` checks pass; it skips while the Cloudflare secrets are absent, issue #19).
2. After each merge the QA lane runs the founder journey against the staging site on all three browsers and screenshots every new screen against docs/design/style-preview-v11.html, docs/design/tokens.css and docs/design/SCREENS_SPEC.md.
3. Every bug becomes a GitHub issue labelled `bug` with a severity label:

| Severity | What it means | What happens |
|---|---|---|
| S1 | a Tier 1 area, a wrong or unapproved send, data loss, or a security hole | no new merges until it is fixed, and the fix lands with a test that fails without it |
| S2 | a feature is broken | the next free fixer takes it immediately |
| S3 | cosmetic | batched into a later polish PR |

An S1 or S2 bug in Tier 2 code that touches sending, data or money promotes that code to Tier 1: the fix adds the Tier 1 tests for it.
