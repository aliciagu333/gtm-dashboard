# BP-28: Learning extras: three-state comparisons, improvement proposals, "What changed" badge, variant detail
Serves: R5, R6, R36 | Decisions: D100, D110, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-27 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- No improvement reaches drafts without the Owner's approval, a passing regression suite, a canary of at most 20% of sends and automatic rollback (LG-4, LG-5).
- Versions are immutable and the changelog is visible.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/LEARNING.md §3 (comparisons), §4, §7 (LG-1…LG-9); docs/design/FEATURES.md rows F-S7-04, F-S7-06, F-S7-07, F-S7-08
Feature IDs covered: F-S7-04, F-S7-06, F-S7-07, F-S7-08. Guardrail IDs enforced: none (re-tests LG-1, LG-4, LG-5).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-28`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The product proposes one well-evidenced improvement per area each cycle, the founder approves it in one step, and every affected draft shows what changed and why.
</objective>

<scope>
In:
- Three-state comparisons (F-S7-04): ahead / no clear difference / behind from P(B>A) thresholds.
- Improvement proposals (F-S7-06): one per bucket per cycle (features, processes, research methods, audits, front/back end per R6), each with diff and evidence; Owner approves; regression suite passes; canary ≤20%; auto-rollback; immutable versions; visible changelog.
- "What changed" badge on drafts affected by an applied lesson, linking to it (F-S7-07).
- Variant detail view: n, posterior, segment, matching the digest numbers (F-S7-08).
Out (do NOT do): changes to caps, gates or thresholds that LG-1 forbids.
Be ambitious inside the scope: two proposals touching the same prompt, a rollback during a canary, and a variant with no data.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-28` row; commit and tag `bp-28-tests-first`. → Gate: all fail for the right reason.
2. Comparisons and variant detail. → Gate: numbers match the digest.
3. Proposals with diff, evidence, approval, regression gate, canary, rollback, changelog. → Gate: unapproved changes never reach drafts.
4. "What changed" badges. → Gate: every affected draft links to its lesson.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| PROPOSAL.approve / .decline | "Approve" / "Decline" on a proposal | Owner | Proposal shown | Chooses | Status updates; canary starts or proposal closes | Version, canary, changelog; audit row | Regression suite failing: Approve disabled with the reason |
| PROPOSAL.diff | "Show the change" | Owner | Proposal shown | Expands | Diff and evidence | None | – |
| CHANGELOG.open | "What changed" changelog | Owner | Any | Opens it | Versions with dates and reasons | None | – |
| BADGE.open | "What changed" badge on a draft | Owner | Draft affected | Opens it | The lesson | None | – |
| VARIANT.open | Variant detail | Owner | Lesson shown | Opens it | n, posterior range, segment | None | Too early: says so |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given P(B>A) values on each side of the thresholds Then states read ahead / no clear difference / behind accordingly (F-S7-04).
- Given an unapproved proposal Then it never reaches drafts; Given a simulated breach during the canary Then rollback fires (F-S7-06).
- Given an applied lesson Then every affected draft shows a "What changed" badge linking to it (F-S7-07).
- Given a variant Then its detail matches the digest numbers (F-S7-08).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-28-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-28 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 4/4 — pasted output.
- Bug-register rows for BP-28 (home + also) with a passing test: 100% — `bugs_for.py BP-28 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-28-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
