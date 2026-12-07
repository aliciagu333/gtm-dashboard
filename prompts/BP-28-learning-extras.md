# BP-28: Learning extras: three-state comparisons, improvement proposals, "What changed" badge, variant detail
Serves: R5, R6, R36 | Decisions: D100, D110, D118 | Depends on: BP-27 (merged) | Recommended effort: medium
Status: approved, lean rewrite (D200)

<objective>
The product proposes one evidence-based improvement per area each week, the founder approves it in one step, and every affected draft shows what changed and why.
</objective>

## Tier 1 rules this touches (verbatim)
- No improvement reaches drafts without the Owner's approval, a passing regression suite, a canary of at most 20% of sends and automatic rollback (LG-4, LG-5). Versions are immutable and the changelog is visible.
- Canary, rollback, Keep and Undo already exist from BP-19 and the regression runner from BP-20: call them, never write a second copy (CC-09). Changes to caps, gates or thresholds that LG-1 forbids cannot be proposed at all (validated in code). The proposer is not the applier (LG-4).
- One founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map so BP-32 only switches them on.

## Must work
1. Migrations with constraints and an upgrade fixture: `proposals` (bucket, cycle, diff, evidence refs, status proposed/approved/declined/canary/kept/rolled_back/expired, config_key, from_version, to_version, regression_run_id, decided_by, decided_at; unique (bucket, cycle)) and `config_changelog` (append-only). A new config version is a new row; old rows are never edited.
2. Three-state comparison: "ahead" when P(B>A) >= 0.90, "behind" when <= 0.10, else "no clear difference", only with >= 40 trials per arm; under 20 per arm "Too early to tell"; 20-39 "no clear difference" with counts. Boundaries 0.899 / 0.90 / 0.101 / 0.10 are tested.
3. One proposal per bucket per weekly cycle (created when the app is open on or after Friday, caught up at next open). Only proposals that change a versioned agent config are applicable. Features and front/back-end proposals are ideas the founder can copy; never applied, no canary.
4. Approve path: Owner approves, BP-20's regression runner must pass (else Approve is disabled with the reason), then BP-19's canary and auto-rollback, then Keep or Undo. No answer in 7 days leaves it at canary size. One active canary per config key; a second waits as "queued behind {name}".
5. "What changed" changelog and a badge on drafts generated under an applied version (older drafts show none).
6. Variant detail: n, posterior mean and 90% range, segment, from the same stats function the digest and BP-19 use. Under 20 trials: counts and "Too early to tell".


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- PROPOSAL.approve / .decline (Approve disabled with the reason while the regression suite fails). Rollback triggers (BP-19): bounces >1%, complaints >=0.1%, reject rate +15 points, P(worse) >= 0.9. The regression run uses the recorded set and public synthetic cases only; any live part counts against the cost cap and is shown first. Features/front-end ideas have no canary and send nothing.

<acceptance_tests>
- Given P(B>A) on each side of 0.90 and 0.10 and arms of 19, 20, 39, 40 trials Then states read ahead / no clear difference / behind / Too early (F-S7-04).
- Given an unapproved proposal Then it never reaches drafts; Given a failing regression run Then Approve is disabled with the reason; Given a simulated breach during the canary Then BP-19's rollback fires and the changelog shows it (F-S7-06). [Tier 1]
- Given two proposals on one config key Then the second waits and only one canary runs; Given a features proposal Then it can be copied but never applied (F-S7-06).
- Given an applied lesson Then drafts generated under its version show a "What changed" badge linking to it, older drafts none (F-S7-07).
- Given a variant Then its detail matches the digest numbers from the same function; no data says "Too early to tell" (F-S7-08).
</acceptance_tests>

## Out of scope
Changes to caps/gates/thresholds; applying a features idea; a second canary, rollback or stats implementation. Rare cases (rollback during a canary beyond the acceptance test, Owner answering on day 8, approval while the regression runner is over the cost cap) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-28` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-28`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D610-D619). Log to docs/build-log/BP-28.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
