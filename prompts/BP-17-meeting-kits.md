# BP-17: Meeting kits, prep timing, after-call outcome card, pre-seed commitment ladder
Serves: R21, R28, R32 | Decisions: D86, D87, D99, D100, D104, D115, D118 | Phase: P6 | Depends on: BP-16 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every fact in a kit cites its source; qualification is a checklist of known or unknown fields, never a number.
- Only outcomes the founder confirms feed learning, and a re-sync never overwrites a field the founder edited.
- The app sends nothing about meetings to prospects; follow-up drafts go to the review queue for approval.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md "Every stage", "1 Discovery", "2 Demo / solution" (later stages are BP-27); CLOSING_PLAYBOOK.md for objections and proof
- research/AG-1-founder-market/INTERVIEW_GUIDE.md (pre-seed discovery)
- docs/design/STAGE_PLAYBOOKS.md §6 (meeting goal and kit), §5 (stop rules); docs/design/SCREENS_SPEC.md §5 Meetings (kit order by stage, outcome card)
- docs/spec/AGENTS.md §3 agent 11 (meeting-kit builder), §2 row 17 (outcome prefill), §5 events; docs/spec/DATA_MODEL.md §3d (meetings, meeting_kits, meeting_outcomes, deals), §4 Meeting state machine
Feature IDs covered: F-S6-01 (Must: discovery and demo), F-S6-03, F-S6-04, F-S6-06, F-S6-14. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-17`. Every printed row becomes a test, committed and tagged before the code. Re-test rows: JOB-24 (meeting times and zones), DB-22 (any stored transcript or attachment stays in the on-device database and its Drive backup, never uploaded elsewhere).
</bug_guards>

<objective>
Before every call the founder knows exactly what to say, ask and offer for that stage; after it, one confirmation records what happened and what's next — so the founder only has to show up.
</objective>

<scope>
In:
- Migrations: meeting_kits, meeting_outcomes, deals (DATA_MODEL §3d; BP-18 builds the pipeline on deals) with constraints and an upgrade fixture (BP-01a).
- Account guards and deals (D169, D182): confirming an outcome as qualified moves the account `meeting → opportunity` and inserts the deal (stage `qualified`, amount and close date from the outcome, owner = the founder) in the same step, which is what BP-18's pipeline reads; confirming an outcome with a close reason and no qualification moves the account `meeting → lost` with that reason (new row in DATA_MODEL §4), feeding the seed disqualifier pattern. Neither moves while the outcome is only prefilled.
- Agent 11 kits (F-S6-01 Must part): discovery and demo kits per stage, opening with a ≤120-word "Say this"; attendees, why they took the meeting, pains and how to handle them, talk track, questions, objections with proof (within permission), the ask, contact count versus the deal-size target, the budget question by meeting 2; each section filled or "no history yet"; one fresh research call, marked "partial — missing fresh news" if it fails.
- Pre-seed discovery kit (F-S6-04): interview guide from INTERVIEW_GUIDE, commitment ask, commitment rate with its denominator.
- Commitment ladder and design-partner tracker (F-S6-14): 5 rungs, default terms (5–8 teams, about 3 months, biweekly 30 minutes, pay-or-convert date), red flags, needs extracted by the AI and the founder independently, then merged.
- Prep timing (F-S6-03): the meeting appears in the digest the day before and as an alert 2 hours before, through BP-09 notifications (in the app and as a browser notification while it is open, and as an email to the founder's own address when it is open at that time); when the app is closed the booking tool's own reminders cover it, and the Meetings page says so.
- Outcome card (F-S6-06): AI prefill from notes or a pasted transcript (through the quarantine), stage reached, qualified-meeting checklist, next step and date, objections, ladder rung at pre-seed, win or loss reason on close; one-step confirm; edit history; "unmatched meeting" item handling; kit version logged; a follow-up draft sent to the review queue.
- Meetings page: week calendar of company cards and the kit view in the SCREENS_SPEC §5 order by stage.
Out (do NOT do): kits for later stages, enterprise packs, artifacts, ask-the-kit (BP-27); call recording (BP-30); rehearsal mode (BP-30); pipeline board and slip flags (BP-18); proof library capture (BP-18).
Be ambitious inside the scope: a meeting with five attendees, a prospect with no public news, an empty transcript, a no-show, and a founder who edits the outcome after the prefill re-runs.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-17` row as failing tests; commit and tag `bp-17-tests-first`. → Gate: all fail for the right reason.
2. Kit builder for discovery and demo by stage, with citations and partial mode. → Gate: every fact cited; "Say this" ≤120 words.
3. Pre-seed discovery kit and commitment ladder. → Gate: rung recorded on every pre-seed outcome.
4. Prep digest and 2-hour alert. → Gate: both delivered in tests.
5. Outcome card with prefill, one-step confirm, edit protection, follow-up draft. → Gate: F-S6-06 tests pass.
6. Meetings page and kit view. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| MEET.open_prep | "Open prep" | Owner | Meeting scheduled | Opens it | Kit in stage order, "Say this" first | None | Kit still building: progress in words; partial: labelled |
| KIT.section | Section disclosures (questions, objections, proof …) | Same | Kit open | Expands one | Section content with sources | None | Empty: "No history yet" |
| OUTCOME.paste | "Paste notes or transcript" | Owner | Meeting held | Pastes text | Prefill updates | Text stored privately; run row | Empty paste: nothing changes |
| OUTCOME.confirm | "Confirm outcome" | Owner | Outcome card prefilled | Edits fields, confirms | Card closes; next step on the account; follow-up draft in the queue | meeting_outcomes confirmed; learning event; edit history; audit row; qualified → account opportunity + one deal (stage qualified); close reason and not qualified → account lost with the reason; a next step with neither stays in meeting | No next step and no close reason: refused with the reason |
| OUTCOME.noshow | "They didn't show" | Owner | Meeting time passed | Presses it | Meeting marked no-show | meetings.status no_show; audit row | – |
| LADDER.rung | Ladder rung picker (pre-seed) | Owner | Pre-seed outcome card | Picks a rung or "none" | Tracker updates | ladder_rung saved | Required before confirm at pre-seed |
| PARTNER.terms.edit | Design-partner terms | Owner | Pre-seed tracker | Edits and saves | New terms shown | Saved; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a discovery or demo meeting at each stage When its kit is built Then every section is filled or says "No history yet", every fact is cited, and "Say this" is ≤120 words (F-S6-01).
- Given qualification fields Then each shows known or unknown, never a number (F-S6-01).
- Given a pre-seed meeting Then the kit uses the interview guide and shows the commitment rate with its denominator (F-S6-04).
- Given a meeting tomorrow and the app open at those times Then the digest includes it the day before and an alert shows 2 hours before; Given the app closed at the alert time Then the alert shows at the next open if the meeting has not started, and is never emailed to anyone but the founder (F-S6-03).
- Given a held meeting When the founder tries to close it without a next step or outcome Then it is refused; Given an unconfirmed outcome Then it is absent from learning; Given a re-sync after an edit Then the edited field is unchanged (F-S6-06).
- Given each pre-seed outcome Then it records a ladder rung or "none" (F-S6-14).
- Given the research call fails Then the kit is marked "partial — missing fresh news" and still opens (agent 11).
- Given an outcome confirmed as qualified Then the account becomes opportunity and one deal at stage qualified exists; Given a close reason and no qualification Then the account becomes lost with the reason; Given an unconfirmed prefill Then neither happens (D169, D182).
- Given a confirmed outcome Then a follow-up draft appears in the review queue and nothing is sent without approval (F-S6-06).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-17-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-17 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
- Bug-register rows for BP-17 (home + also) with a passing test: 100% — `bugs_for.py BP-17 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-17-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
