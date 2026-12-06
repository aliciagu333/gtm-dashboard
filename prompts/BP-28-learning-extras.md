# BP-28: Learning extras: three-state comparisons, improvement proposals, "What changed" badge, variant detail
Serves: R5, R6, R36 | Decisions: D100, D110, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-27 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- No improvement reaches drafts without the Owner's approval, a passing regression suite, a canary of at most 20% of sends and automatic rollback (LG-4, LG-5).
- Versions are immutable and the changelog is visible.
- Canary, rollback, Keep and Undo already exist from BP-19 (LG-4, LG-5) and the regression runner from BP-20; this prompt calls them and never writes a second copy (CC-09).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/LEARNING.md §3 (comparisons), §4, §7 (LG-1…LG-9); docs/design/FEATURES.md rows F-S7-04, F-S7-06, F-S7-07, F-S7-08
Pre-flight D610–D614 (this prompt's plan fixes). Feature IDs covered: F-S7-04, F-S7-06, F-S7-07, F-S7-08. Guardrail IDs enforced: none (re-tests LG-1, LG-4, LG-5).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-28`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The product proposes one well-evidenced improvement per area each cycle, the founder approves it in one step, and every affected draft shows what changed and why.
</objective>

<scope>
In:
- Migrations (D610; no table holds proposals or the changelog), each with constraints and an upgrade fixture (BP-01a): `proposals` (bucket, cycle, diff, evidence refs, status proposed / approved / declined / canary / kept / rolled_back / expired, config_key, from_version, to_version, regression_run_id, decided_by, decided_at; unique (bucket, cycle)) and `config_changelog` (version, config_key, proposal or lesson id, reason, at; append-only). Versions are rows in the existing versioned configs (`agent_configs` unique per version): a new version is a new row and an old one is never edited.
- Three-state comparisons (F-S7-04) from LEARNING §3: "ahead" when P(B>A) ≥ 0.90, "behind" when P(B>A) ≤ 0.10, otherwise "no clear difference", and only with at least 40 trials per arm; below 20 trials per arm "Too early to tell", 20–39 "no clear difference" with counts (D611: LEARNING gives 0.90 and 40 per arm for Directional, the 0.10 mirror matches LG-5's P(worse) ≥ 0.9). Boundaries 0.899 / 0.90 / 0.101 / 0.10 are tested.
- Improvement proposals (F-S7-06): one per bucket per weekly cycle (the BP-19 Last week cycle; created when the app is open on or after Friday, caught up at the next open), buckets features, processes, research methods, audits, front/back end (R6). Only proposals that change a versioned agent config (prompts, query templates, research order, skeletons, sequence and kit templates) can be applied here; a features or front/back-end proposal is shown as an idea the founder can copy for the open-source project and is never applied, has no canary and sends nothing (the product is a static site, so there is no server to change, D612). Each proposal has a diff and evidence; the proposer is not the applier (LG-4); changes to caps, gates or thresholds that LG-1 forbids cannot be proposed at all (validated in code).
- Approval path: Owner approves → BP-20's regression runner (recorded set, public synthetic cases only, any live part counted against the cost cap and shown first) must pass or Approve stays disabled with the reason → BP-19's canary (≤20% of sends) and auto-rollback (bounces >1%, complaints ≥0.1%, reject rate +15 points, P(worse) ≥0.9) → Keep or Undo; no answer in 7 days leaves it at canary size, never expanded. At most one active canary per config key: a second proposal touching the same prompt waits as "queued behind {name}" (two changes at once would confound the canary), D613.
- "What changed" changelog and badge (F-S7-07): each draft already carries its `config_version`; the badge shows when that version came from an applied proposal or lesson and links to its changelog row; drafts generated before the change show no badge, and a regenerated draft gets the new one.
- Variant detail view (F-S7-08): n, posterior mean and 90% range, segment, from the same stats function the digest and BP-19 use (one function, a test compares both screens' numbers); fewer than 20 trials shows counts and "Too early to tell", no point percentage under 100.
Out (do NOT do): changes to caps, gates or thresholds that LG-1 forbids; applying a features or front/back-end idea; a second canary, rollback or stats implementation.
Be ambitious inside the scope: two proposals touching the same prompt, a rollback during a canary, a variant with no data, an Owner who answers on day 8, and a proposal approved while the regression runner is over the cost cap.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-28` row; commit and tag `bp-28-tests-first`. → Gate: all fail for the right reason.
2. Migrations and upgrade fixtures; comparisons and variant detail. → Gate: numbers match the digest and the threshold boundaries pass.
3. Proposals with diff, evidence, approval, regression gate, BP-19 canary and rollback, one canary per config key, changelog. → Gate: unapproved changes never reach drafts.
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
| PROPOSAL.queued | "Queued behind {proposal}" status | Owner | Two proposals on one config key | Opens the second | Shows why it waits | None | – |
| PROPOSAL.idea | "Copy this idea" on a features or front/back-end proposal | Owner | Idea shown | Presses it | Text copied | None (nothing is sent or applied) | – |
| VARIANT.open | Variant detail | Owner | Lesson shown | Opens it | n, posterior range, segment | None | Too early: says so |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given P(B>A) values on each side of 0.90 and 0.10, and arms of 19, 20, 39 and 40 trials Then states read ahead / no clear difference / behind / Too early accordingly (F-S7-04).
- Given an unapproved proposal Then it never reaches drafts; Given a failing regression run Then Approve is disabled with the reason; Given a simulated breach during the canary Then BP-19's rollback fires and the changelog shows it (F-S7-06).
- Given two proposals on the same config key Then the second waits and only one canary runs; Given a features proposal Then it can be copied but never applied (F-S7-06).
- Given an applied lesson Then every draft generated under its version shows a "What changed" badge linking to it, and older drafts show none (F-S7-07).
- Given a variant Then its detail matches the digest numbers from the same function, and a variant with no data says "Too early to tell" (F-S7-08).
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
