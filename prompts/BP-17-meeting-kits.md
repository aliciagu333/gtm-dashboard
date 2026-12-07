# BP-17: Meeting kits, prep timing, after-call outcome card, pre-seed commitment ladder
Serves: R21, R28, R32 | Decisions: D86, D87, D99, D100, D104, D115, D118, D169, D200, D520, D522 | Phase: P6 | Depends on: BP-16 (merged)
Recommended effort: medium (all Tier 2 except the JOB-24 re-test and the self-only notification email)
Status: lean rewrite (D200, D521). Rare cases moved to docs/HARDENING_BACKLOG.md "Batch BP-16 to BP-20".

<objective>
Before every call the founder knows what to say, ask and offer for that stage; after it, one confirmation records what happened and what is next.

</objective>

Feature IDs covered: F-S6-01 (Must: discovery and demo), F-S6-03, F-S6-04, F-S6-06, F-S6-14. Guardrail IDs enforced: none.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-17`. Tier 1 re-test rows: JOB-24, DB-22. Other rows for this prompt are Tier 2 (reviewer checklist, no test).
</bug_guards>

## Tier 1 rules this touches (verbatim)
- The app sends nothing about meetings to prospects; follow-up drafts go to the review queue for approval.
- Notifications go only to the founder's own address through their own Gmail, never to a person in `people` (D116 as amended by D118).
- JOB-24 re-test: meeting times keep UTC plus the attendee's zone. DB-22 re-test: a stored transcript or attachment stays in the on-device database and its Drive backup, never uploaded elsewhere.
- Every fact in a kit cites its source; qualification is a checklist of known or unknown fields, never a number. Only outcomes the founder confirms feed learning; a re-sync never overwrites a field the founder edited.
- v1 has one founder per workspace (D118): every control is the Owner's; keep other roles' rules in the permissions map for BP-32.

<acceptance_tests>
## Must work (written with the code, Tier 2; JOB-24 and DB-22 re-tests are Tier 1)
1. Discovery and demo kits at each stage: every section filled or "No history yet", every fact cited, "Say this" ≤120 words; qualification fields show known/unknown, never a number (F-S6-01).
2. A pre-seed meeting uses the interview guide and shows the commitment rate with its denominator (F-S6-04); every pre-seed outcome records a ladder rung or "none" (F-S6-14).
3. Research call fails → the kit is marked "partial — missing fresh news" and still opens.
4. Meeting tomorrow, app open → the digest includes it the day before and an alert shows 2 hours before; app closed at alert time → shown at next open if the meeting has not started; never emailed to anyone but the founder (F-S6-03).
5. Held meeting with no next step and no close reason → close refused; unconfirmed outcome → absent from learning; a re-sync after an edit leaves the edited field unchanged (F-S6-06). An empty paste changes nothing.
6. Account guards (D169, D520): outcome confirmed as qualified → account `meeting → opportunity` and one deal (stage `qualified`, amount and close date from the outcome, owner the founder) in the same step; close reason and no qualification → `meeting → lost` with the reason; an unconfirmed prefill moves neither; a next step with neither stays `meeting`.
7. A confirmed outcome puts a follow-up draft in the review queue; nothing is sent without approval.
8. "They didn't show" marks the meeting `no_show`.

</acceptance_tests>

## What to build
- Migrations: `meeting_kits`, `meeting_outcomes`, `deals`, with constraints and an upgrade fixture (BP-01a). DATA_MODEL §3d: `meeting_kits(stage = kit stage per D601/D605, kit_version, content with claim refs)`; `meeting_outcomes(prefill, confirmed, confirmed_by, next_step, next_step_date, ladder_rung, close_reason, edit_history)` with: confirmed needs a next step or a close reason, and a re-sync never overwrites confirmed fields; `deals(account_id, stage, amount_est, close_date, close_date_changes, lost_reason, owner_user_id)`. Meeting states: booked → rescheduled → held / no_show / cancelled; held → outcome_confirmed.
- Agent 11 kit builder (research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md "Every stage", "1 Discovery", "2 Demo / solution"; STAGE_PLAYBOOKS §6; SCREENS_SPEC §5 order): opens with "Say this"; attendees, why they took the meeting, pains, talk track, questions, objections with proof (within permission), the ask; one fresh research call. The handler for BP-16's `meeting_kit` job lives here.
- Pre-seed kit from research/AG-1-founder-market/INTERVIEW_GUIDE.md; commitment ladder with 5 rungs and the rung picker (required before confirm at pre-seed).
- Prep timing through BP-09 notifications (in app, browser notification, email to self only while open); when the app is closed the booking tool's reminders cover it and the Meetings page says so.
- Outcome card: AI prefill from notes or pasted transcript through the quarantine, stage reached, qualified checklist, next step and date, objections, rung, win/loss reason; one-step confirm; edit history; unmatched-meeting handling; kit version logged.
- Meetings page: week calendar of company cards and the kit view.

## Controls
MEET.open_prep, KIT.section, OUTCOME.paste, OUTCOME.confirm, OUTCOME.noshow, LADDER.rung: none sends, loses data or spends, so register them in tests/contracts/registry.json with `"tier": 2` (D521); the founder-journey e2e (tests/e2e/journey/founder-journey.spec.ts) gets a "meeting → outcome → follow-up draft" step. Design checks: tokens.css only, UI_COPY checklist, axe clean, keyboard path, 320 px.

## Out of scope
Kits for later stages, enterprise packs, ask-the-kit (BP-27); call recording and rehearsal (BP-30); pipeline board, slip flags, proof capture (BP-18); editable design-partner terms and independent AI-versus-founder needs extraction (backlog).

<checks>
## Checks
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR (paste command and output); `python3 scripts/bugs_for.py BP-17` (Tier 1 rows tested, Tier 2 rows on the reviewer checklist). CI runs the 3-browser e2e.

</checks>

## When done
Light reviewer pass (correctness, scope, tokens, WCAG basics) → docs/build-log/BP-17.md (start and merge time) → docs/build_queue.json → a line in docs/BUILD_LESSONS.md if useful.

<on_failure>
If a test or rail is wrong, fix it with evidence and record a D# (D140).
</on_failure>
