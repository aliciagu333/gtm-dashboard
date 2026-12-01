# BP-19: Learning loop: event log, stats rule, lessons, north star, stage decision rules
Serves: R5, R6, R22, R35 | Decisions: D79, D81, D87, D99, D100, D115, D118 | Phase: P6 | Depends on: BP-18 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Learning never raises volume or changes any cap, ramp, window, gate or the bulk-approve bar; it never applies itself — the Owner keeps or undoes every change (LG-1, LG-4).
- Every rate shows its count and denominator; small samples say "Too early to tell" or "Directional", never a confident percentage.
- Learning counts only positive human replies, meetings, commitments, qualified opportunities and wins; never auto-replies, bounces, opt-outs, LinkedIn data or prospect free text (LG-2, LG-3).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/LEARNING.md (all sections, including the guardrails LG-1…LG-9 and their tests)
- docs/design/STAGE_PLAYBOOKS.md §7 (decision rules); docs/design/SCREENS_SPEC.md §6 Last week, §5 Accounts (Lessons tab)
- docs/spec/DATA_MODEL.md §3e (events, lessons, lesson_decisions, stage_rules); docs/design/FEATURES.md rows F-S7-01, 02, 03, 05, 09, 11, 12
Feature IDs covered: F-S7-01, F-S7-02, F-S7-03, F-S7-05, F-S7-09, F-S7-11, F-S7-12. Guardrail IDs enforced: none from GUARDRAILS_CODE (LEARNING LG-1…LG-9 are tested here).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-19`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-63 (period boundaries half-open, no midnight double count), UI-70 (dates and numbers in the user's locale), SEC-35 (security-relevant events logged and alerting), UI-74 re-test (every chart has a table and no color-only series), DB-41 re-test (sequence gaps are not tampering), AI-64 and AI-68 re-tests (cost per run and per step attributed correctly).
</bug_guards>

<objective>
Every week the founder gets an honest, plain-words account of what worked, how sure we are, and one suggested change they can keep or undo — and the agents get better only through changes the founder approved.
</objective>

<scope>
In:
- Migrations: lessons, lesson_decisions (DATA_MODEL §3e) with constraints and an upgrade fixture (BP-01a).
- Event log (F-S7-01): the append-only events table from BP-06 per LEARNING §1; this prompt adds the filters and stats on top with source, version and timestamp; no_reply at sequence end + 7 days only after deliverability is clean; account as the unit for targeting, contact for messages.
- Stats rule (F-S7-03, LEARNING §3): Beta-Binomial with weak benchmark priors; display tiers at n <20 or <5 events, 20–99, ≥100; three-state comparison words; plain ⓘ on ranges.
- Lesson thresholds and labels (F-S7-05, F-S7-12): Too early / Directional / Lesson; clustered by account; one big-swing variable per test; "directional" below about 750 per arm.
- Thompson-sampling allocation of skeletons with a 30% uniform floor, refit weekly; every sequence still Owner-approved.
- Weekly lessons (F-S7-02, LEARNING §4): the Last week card (Friday to Monday) and the same weekly email; "Did last week's change work?", up to 3 lessons, this week's plan; Keep / Undo for the Owner (delegation to an Admin returns in BP-32); no answer in 7 days keeps the change at canary size; written from structured fields and counts only.
- Stage decision rules (F-S7-11, LEARNING §5): weekly checks firing prompts on the Accounts tab and in the email, each labelled with its source or "our estimate"; deliverability checked first; founder edits apply next week; "Your numbers" after about 200 accounts or 10 opportunities.
- North-star tile (F-S7-09): qualified meetings held per accounts contacted (commitments at pre-seed), then deals; settings for the meetings target and account count; never a rate without its count.
- Lessons tab on Accounts (replacing the BP-05b placeholder); ranking hook from BP-05b adjusted only by kept lessons.
- Learning guardrails LG-1…LG-9 with their refusal tests; canary ≤20%; auto-rollback triggers (LG-5); habituation spot-check (LG-8).
Out (do NOT do): judges and the eval suite (BP-20); improvement proposals across product areas, variant detail views and "What changed" badges (BP-28).
Be ambitious inside the scope: zero data, one huge segment, a lesson that would reduce volume, a founder who never answers, and a week with a deliverability problem.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers), `bugs_for.py BP-19` row and an LG-1…LG-9 refusal test each; commit and tag `bp-19-tests-first`. → Gate: all fail for the right reason.
2. Event log and filters (LG-2, LG-3, LG-6, LG-7, LG-9). → Gate: excluded events never reach metrics.
3. Stats engine, display tiers and labels. → Gate: display matches the rule at n = 19, 20, 99, 100.
4. Allocation with the floor. → Gate: every arm keeps at least its floor share.
5. Lessons writer, Last week card, weekly email, Keep / Undo, canary and rollback. → Gate: LG-1, LG-4, LG-5 pass.
6. Stage decision rules and editable thresholds. → Gate: each rule fires on its fixture and labels its source.
7. North-star tile and Lessons tab. → Gate: no rate without its count anywhere (DOM scan).
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| LESSON.keep | "Keep" | Owner | Lesson or last week's change shown | Presses it | "Kept"; plan updates | lesson_decisions keep; change expands beyond canary; audit row | – |
| LESSON.undo | "Undo" | Owner | Same | Presses it | "Undone" | Reverts to last known-good version within one cycle; audit row | – |
| RULE.prompt.act | Decision-rule prompt actions (Keep / Reframe / Kill, Change segment …) | Owner | Rule fired | Chooses | Prompt closes; next step shown | Decision stored; audit row | Deliverability flagged: "Fix sending health first" instead |
| RULE.threshold.edit | Edit a threshold | Owner | Settings → Decision rules | Changes a value and saves | "Applies from next week" | stage_rules new value; audit row | Locked guardrail fields: not editable |
| NORTH.settings | Meetings target and account count | Owner | North-star tile | Edits and saves | Tile recalculates | Settings saved | – |
| NORTH.table | "View as table" on the tile chart | Owner | Tile shown | Presses it | Table with counts and denominators | None | Too early: "Too early to tell" with counts |
| LESSONS.tab | Lessons tab entries | Owner | Accounts → Lessons | Opens a lesson | Detail with count, period, label | None | None yet: empty state |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given every event Then it has source, version and timestamp, and auto-replies, bounces, opt-outs and LinkedIn data never count toward message quality (F-S7-01, LG-2, LG-3).
- Given n = 19, 20, 99 and 100 Then the display is counts + "Too early to tell", counts + range, counts + range, and % with range respectively (F-S7-03).
- Given a lesson Then it shows n, period, metric and label (Too early / Directional / Lesson), and "our estimate" where judgment-based (F-S7-02, F-S7-12).
- Given a comparison below P 0.90 or below 40 per arm Then it cannot be applied; Given P 0.95 with a pre-registered comparison or a second-segment replication Then it can be offered as a lesson (F-S7-05).
- Given a lesson that would raise volume, change a cap, window, gate or the bulk-approve bar When proposed Then it is refused and logged (LG-1).
- Given a proposed change Then it waits for the Owner's Keep, runs at canary ≤20%, and rolls back on its own if bounces exceed 1%, complaints reach 0.1% or the reject rate rises 15 points (LG-4, LG-5).
- Given seed at 200 accounts with fewer than 2 meetings per 100 Then the prompt "Change segment or angle, not wording" fires, labelled with its source, after deliverability is checked (F-S7-11).
- Given an edited threshold Then it takes effect next week (F-S7-11).
- Given the north-star tile Then it never shows a rate without its count (F-S7-09).
- Given a suppressed person Then they are never used as a lookalike seed (LG-9).
- Given a lesson whose arm has P(worse) ≥0.9 versus the current default Then it is rolled back automatically and the Owner is told (LG-5).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-19-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-19 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 11/11 — pasted output.
- Bug-register rows for BP-19 (home + also) with a passing test: 100% — `bugs_for.py BP-19 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-19-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
