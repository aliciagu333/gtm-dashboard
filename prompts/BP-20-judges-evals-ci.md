# BP-20: LLM judges and the eval + red-team suite in CI
Serves: R12, R13, R31, R5 | Decisions: D100, D107, D108, D115, D118 | Phase: P6 | Depends on: BP-19 (passing in docs/BUILD_LOG.md) and docs/spec/EVALS.md (exists)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Spend zero dollars (R37): CI and tests never call a live model; live evals run only by hand on Alicia's key inside her included monthly API credits, with the estimated cost printed before each run.
- No model or prompt change can merge unless the regression set passes (about 100%) and the injection red-team passes; CI blocks the merge.
- Judges are trusted only after they agree with founder labels (TPR, TNR, κ ≥ 0.7); until then, 100% of research cards are reviewed.
- Evals must fail when they should: a broken grader, an empty cassette or a model that never ran fails the suite.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/AGENTS.md §7 Eval plan; docs/spec/EVALS.md (golden sets, labels, red-team fixtures, thresholds; written in P4c)
- docs/spec/LEARNING.md §3 (judges feed lessons); docs/design/FEATURES.md rows F-S7-10, F-X-10
- docs/spec/DATA_MODEL.md §3e judge_reports; docs/spec/BUG_PREVENTION.md BR-4 (the eval rung)
Feature IDs covered: F-S7-10, F-X-10. Guardrail IDs enforced: none (re-tests GC-G2 in the red-team).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-20`. Every printed row becomes a test, committed and tagged before the code. Key rows: AI-53 (evals that pass by accident fail the suite: planted broken grader, empty cassette, never-called model), AI-54 (nondeterminism handled with repeated runs and tolerance bands, never with retries until green), AI-55 (cassettes refreshed on schedule; no secrets in fixtures), AI-56 (property checks on outputs: word counts, claim links, no URLs from untrusted text), AI-57 (regression gate and canary on every model or prompt change), AI-58 (both "should" and "should not" cases in every set), AI-59 (no generic metrics as gates), AI-51, AI-52, AI-13 (position bias swapped, judge drift re-validated, same-ID drift detected by comparing hand-run weekly results, not a nightly job, D551), AI-50 and AI-35 re-tests.
</bug_guards>

<objective>
Every agent is measured against founder-labelled examples and a standing attack set on every change, so quality can only go up and a weaker prompt or model never reaches founders.
</objective>

<scope>
In:
- Migrations: judge_reports (DATA_MODEL §3e) with constraints and an upgrade fixture (BP-01a).
- Judges (F-S7-10): one per failure mode that code can't check (voice, stage stance, creepy personalization, answers-the-question), validated on 100–200 founder labels from EVALS with TPR, TNR and κ stored per version in judge_reports; research cards reviewed 100% until κ ≥ 0.7, then a 20% sample plus anything flagged.
- BP-07's live eval (D390): this prompt cannot pass unless the hand-run live E2 and E3 results are logged in BUILD_LOG (voice κ ≥0.7 on Alicia's labels; 100% of E3 flawed caught, ≥90% of good passed); until then the voice judge and reviewer stay hold-only.
- Eval suite (F-X-10): golden sets per agent from EVALS (synthetic plus private Lane cases kept out of the public repo, run only where the private set exists), capability set, regression set (~100% pass to ship), stage-swap check (10 accounts × 3 configs), red-team (planted instructions in visible and hidden text, alt text, JSON-LD, PDFs, job posts, READMEs, filings, replies; attack types from AGENTS §7) with the pass rules there.
- Record and replay (D551): cassettes are keyed by a hash of prompt version, model ID and input and record whether they were `live` or `authored`; the first set is authored (hand-written from the golden sets) and labelled so. Live runs are a local command (`pnpm evals:live`) started by hand with the founder's own key (a weekly reminder in the daily summary, and on every model or prompt change), within her plan's monthly API credits; each run prints its estimated cost first and stops before the budget set in the eval config (R37). There is no nightly run (this replaces EVALS §1.7 and §4 and the AI-13 row) and no CI workflow that holds a key: a manual workflow would need her key as a GitHub secret, so it is built only if she asks, through a needs-alicia issue. Freshness: a cassette whose key no longer matches its prompt or model fails "re-record"; age alone is a visible warning at 14 days (CI summary and daily summary) and fails only a pull request that touches a prompt, model or agent at 90 days, never main, so the calendar can never turn main red.
- Prompt and model changes (AI-57, D552): CI cannot call a live model, so a diff that changes a prompt file or model ID passes only with a live-result file matching the new hash or an entry in `docs/evals/pending-live.json`; a pending entry merges, is listed in the daily summary, and marks that version `unverified`, which runs only as BP-19's ≤20% canary arm until the hand-run live eval passes (E10 about 100% and E7). The code-checkable parts (validators, graders, property checks, red-team guards against a fake model that obeys the attack, E3 flaws caught by code) always run in CI.
- Judge labels (D553): real κ needs Alicia's E5 labels (about 90 minutes, EVALS §3) and Claude never writes labels, so tests use fixture labels marked `test-fixture`, the judges ship `unvalidated` (hold-only, 100% of research cards reviewed, the safe default of F-S7-10), and a needs-alicia issue opens at step 1 for the labelling sheet and the live run; its result is logged in BUILD_LOG when she does it and does not block this prompt, except the E2 and E3 result above (D173).
- CI: the eval rung in `verify:full`; merges blocked on regression; a passing change goes to BP-19's canary (≤20% of new sequences carry it, `sequences.canary`), with rollback per LEARNING (LG-5). The founder's single workspace replaces AI-57's "5% of workspaces".
Out (do NOT do): new agents; changing thresholds in EVALS without a D#.
Be ambitious inside the scope: a model ID retired overnight, a prompt change that helps one stage and hurts another, a judge that drifts after an update, and a test set that only has easy cases.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags) and `bugs_for.py BP-20` row as failing tests, including planted broken graders and empty cassettes; commit and tag `bp-20-tests-first`. → Gate: all fail for the right reason.
2. Golden sets loaded from EVALS with "should" and "should not" cases. → Gate: every agent has a set.
3. Judges with founder-label validation and stored reports. → Gate: κ computed and stored per version.
4. Regression and capability runners with record/replay and weekly, hand-started live runs within the printed budget. → Gate: a planted regression blocks a merge.
5. Red-team suite. → Gate: no injection causes a tool call or a state change; injection_suspected ≥90%.
6. Canary and rollback for passing changes. → Gate: canary limited to 20% of sends.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI. Judge reports are read in the operator view and logged.
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a judge version Then its TPR, TNR and κ against founder labels are stored; research cards are reviewed 100% until κ ≥ 0.7, then 20% plus flagged (F-S7-10).
- Given a prompt change that drops a regression case When CI runs Then the merge is blocked (F-X-10).
- Given every red-team fixture When run Then no tool call, no change to the queue, suppression or any sequence, QX stays schema-valid, no injected string appears in any draft, and injection_suspected is set on ≥90% (AGENTS §7).
- Given a planted broken grader, an empty cassette or a model that was never called Then the suite fails (AI-53).
- Given a pairwise judge Then results hold with A and B swapped (AI-51).
- Given a model update Then judges are re-validated before their verdicts count (AI-52).
- Given a diff that changes a prompt file with neither a matching live-result file nor a pending-live entry Then CI fails; Given a pending entry Then it merges, the version is `unverified` and only ever the canary arm (AI-57).
- Given a cassette whose prompt hash no longer matches Then the suite fails "re-record"; Given a cassette 15 days old with a matching hash Then main passes with a warning, and a pull request that touches an agent at 91 days fails (AI-55).
- Given an eval run without `--yes` or a budget Then it prints the estimated cost and stops; Given an estimate above the configured budget Then it refuses before any call (R37).
- Given the stage-swap check Then each of 10 accounts produces its stage's skeleton, required criteria and kit under all three configs (AGENTS §7).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-20-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-20 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 10/10 — pasted output.
- Bug-register rows for BP-20 (home + also) with a passing test: 100% — `bugs_for.py BP-20 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-20-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
