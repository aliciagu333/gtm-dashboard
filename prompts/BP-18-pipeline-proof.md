# BP-18: Pipeline board, slip flags, proof library
Serves: R21, R32 | Decisions: D79, D87, D99, D101, D115, D118 | Phase: P6 | Depends on: BP-17 (passing in docs/BUILD_LOG.md)
Recommended effort: medium
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every move works by menu and keyboard; dragging is never the only way (WCAG 2.5.7).
- Drafts may only use a customer's name, logo or quote at the permission level the founder recorded.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §1 item 7 (Deals that need attention), §5 Meetings (Pipeline filter, stalled first, named reasons)
- docs/design/FEATURES.md rows F-S6-07, F-S6-08, F-S6-15; research/AG-15-flows-gaps/FINDINGS.md C1–C3 (slip thresholds)
- docs/spec/DATA_MODEL.md §3d deals, §3b proof_items; docs/spec/LEARNING.md §1 (events from deal moves)
Feature IDs covered: F-S6-07, F-S6-08 (Must), F-S6-15. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-18`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-76 (every drag has a menu and keyboard alternative), JOB-20 re-test (a rescheduled meeting still counts as scheduled activity), UI-06 (the board refreshes after each reply and booking check), UI-92 re-test (board performance with seeded deals).
</bug_guards>

<objective>
The founder sees which deals are stalling and exactly why, moves deals in one action, and builds a proof library that drafts can safely draw on.
</objective>

<scope>
In:
- Uses deals (created in BP-17) and proof_items (created in BP-06); no new tables beyond indexes.
- Pipeline (F-S6-07) as the Meetings → Pipeline filter: stages discovery → qualified → evaluation → proposal → won / lost; "Move to stage" menu on every card plus keyboard.
- Slip flags (F-S6-08 Must part): no dated next step, no meeting within the threshold (7 days for the shortest cycle), or close date moved; a scheduled meeting counts as activity; thresholds from the sales-cycle answer (BP-04b stage_rules); each flag names its reason; Today's "Deals that need attention" (stalled only, at most 3, each with one action).
- Close: won or lost with a reason (lost reasons feed the seed disqualifier pattern). Account guard (D169): the `opportunity → won / lost` transition is accepted only when the deal is closed with a reason, and the deal close and the account move happen in one step (BP-17 already moved `meeting → opportunity` and created the deal).
- Proof library (F-S6-15): after a win, capture outcome metric, quote and naming permission (named / logo / anonymized / none); the BP-06 Why writer and BP-07 drafter already read proof through one permission function (BP-06); this prompt wires capture into it and adds no second copy (CC-09).
Out (do NOT do): editing slip thresholds (BP-27); win/loss call prompt and stage-pattern tracker (BP-27); deal forecasting.
Be ambitious inside the scope: 200 deals, a deal moved backwards, a close date moved twice, and a proof item whose permission is lowered after drafts were written.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-18` row as failing tests; commit and tag `bp-18-tests-first`. → Gate: all fail for the right reason.
2. Pipeline view with menu and keyboard moves (the owner filter and read-only Viewers return in BP-32; v1 has one founder, D118). → Gate: F-S6-07 passes.
3. Slip flags and "Deals that need attention" on Today. → Gate: F-S6-08 passes.
4. Close with reasons. → Gate: reasons stored and visible.
5. Proof library and permission enforcement in drafts. → Gate: F-S6-15 passes, including a lowered permission.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| PIPE.move | "Move to stage" menu (and keyboard) | Owner | Deal card | Picks a stage | Card moves; status line; Undo | deals.stage; learning event; audit row | – |
| PIPE.filter.stage | Stage filter chips | Owner | Pipeline shown | Picks a stage | Only that stage's cards; count shown | None | No deals: empty state |
| PIPE.close | "Close as won" / "Close as lost" with reason | Owner | Deal card | Picks and gives a reason | Card moves to won or lost; won opens proof capture | deals updated; lost_reason; audit row | No reason: refused |
| SLIP.action | The one action on a stalled deal ("Suggest next step" …) | Owner | Deal flagged | Presses it | Goes to the step (draft or date picker) | Per action | – |
| PROOF.save | Proof capture form (metric, quote, permission) + Save | Owner | Deal won | Fills and saves | Listed in the proof library | proof_items row; audit row | Missing permission: refused |
| PROOF.permission | Permission change on a proof item | Owner | Proof listed | Lowers or raises it | Updated; affected drafts flagged for review | proof_items.permission; drafts above it voided | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given any deal When moved by the menu or by keyboard Then it moves; dragging is never required (F-S6-07, UI-76).
- Given a deal with no dated next step for longer than its threshold Then it is flagged "No dated next step for {n} days"; Given a meeting scheduled Then no flag (F-S6-08).
- Given different sales-cycle answers Then thresholds differ accordingly (F-S6-08, F-S1-13).
- Given a deal closed as won or lost Then the account moves to won or lost with the reason; Given a close with no reason Then it is refused and nothing moves (D169).
- Given a proof item marked anonymized When a draft uses it Then the customer is not named; Given no permission recorded Then no draft names the customer (F-S6-15).
- Given a permission lowered after drafts were written Then those drafts are voided and flagged for review (F-S6-15).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-18-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-18 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-18 (home + also) with a passing test: 100% — `bugs_for.py BP-18 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-18-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
