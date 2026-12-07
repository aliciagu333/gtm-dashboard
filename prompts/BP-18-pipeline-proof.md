# BP-18: Pipeline board, slip flags, proof library
Serves: R21, R32 | Decisions: D79, D87, D99, D101, D115, D118, D169, D200 | Phase: P6 | Depends on: BP-17 (merged)
Recommended effort: medium (Tier 2; only the proof-permission rule touches what drafts may say)
Status: lean rewrite (D200, D531). Rare cases moved to docs/HARDENING_BACKLOG.md "Batch BP-16 to BP-20".

<objective>
The founder sees which deals are stalling and exactly why, moves a deal in one action, and builds a proof library that drafts can safely draw on.

</objective>

Feature IDs covered: F-S6-07, F-S6-08 (Must), F-S6-15. Guardrail IDs enforced: none.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-18`. Tier 1 re-test rows: JOB-20, UI-92. UI-76 (every drag has a menu and keyboard alternative) and UI-06 are Tier 2 (reviewer checklist, no test).
</bug_guards>

## Rules to keep (verbatim)
- Every move works by menu and keyboard; dragging is never the only way (WCAG 2.5.7, UI-76).
- Drafts may only use a customer's name, logo or quote at the permission level the founder recorded.
- v1 has one founder per workspace (D118): every control is the Owner's; keep other roles' rules in the permissions map for BP-32.
- Tier 1 re-tests that stay tests: JOB-20 (a rescheduled meeting still counts as scheduled activity) and UI-92 (the board stays fast with seeded deals; seed a few hundred).

<acceptance_tests>
## Must work (written with the code; Tier 2 except the re-tests above)
1. Any deal moves by the "Move to stage" menu or by keyboard; dragging is never required (F-S6-07).
2. A deal with no dated next step for longer than its threshold is flagged "No dated next step for {n} days"; a scheduled meeting (including a rescheduled one) means no flag (F-S6-08).
3. Different sales-cycle answers give different thresholds (7 days for the shortest cycle; from BP-04b `stage_rules`) (F-S1-13).
4. A close date moved is flagged; each flag names its reason; Today's "Deals that need attention" shows stalled deals only, at most 3, each with one action.
5. Close as won or lost needs a reason; with a reason the deal and the account move together (`opportunity → won / lost`, D169); without a reason nothing moves. Lost reasons feed the seed disqualifier pattern.
6. Proof: marked anonymized → the customer is not named in a draft; no permission recorded → no draft names the customer; permission lowered after drafts were written → those drafts are voided and flagged for review (F-S6-15).
7. The board refreshes after each reply and booking check (UI-06).

</acceptance_tests>

## What to build
- No new tables beyond indexes: uses `deals` (BP-17: account_id, stage, amount_est, close_date, close_date_changes, lost_reason, owner_user_id) and `proof_items` (BP-06).
- Pipeline as the Meetings → Pipeline filter: stages discovery → qualified → evaluation → proposal → won / lost; stage filter chips with counts; empty state.
- Slip flags (F-S6-08) and the Today card; thresholds from `stage_rules`.
- Close flow; on won, open proof capture.
- Proof library (F-S6-15): outcome metric, quote, naming permission (named / logo / anonymized / none); wired into BP-06's single permission function used by the Why writer and BP-07 drafter. No second copy (CC-09).
- Controls: PIPE.move (status line and Undo; learning event), PIPE.filter.stage, PIPE.close, SLIP.action, PROOF.save (missing permission refused), PROOF.permission. None sends, loses data or spends: register in tests/contracts/registry.json with `"tier": 2` (D531). Extend tests/e2e/journey/founder-journey.spec.ts with "deal won → proof saved". Design checks: tokens.css only, UI_COPY checklist, axe clean, keyboard path, 320 px.

## Out of scope
Editing slip thresholds (BP-27); win/loss call prompt and stage-pattern tracker (BP-27); deal forecasting; deals moved backwards and a close date moved twice (backlog).

<checks>
## Checks
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR (paste command and output); `python3 scripts/bugs_for.py BP-18` (Tier 1 rows tested; UI-76 on the reviewer checklist). CI runs the 3-browser e2e.

</checks>

## When done
Light reviewer pass → docs/build-log/BP-18.md (start and merge time) → docs/build_queue.json → a line in docs/BUILD_LESSONS.md if useful.

<on_failure>
If a test or rail is wrong, fix it with evidence and record a D# (D140).
</on_failure>
