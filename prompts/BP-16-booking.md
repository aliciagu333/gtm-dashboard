# BP-16: Booking link and booking capture
Serves: R21, R22, R32 | Decisions: D84, D99, D108, D112, D113, D115 | Phase: P6 | Depends on: BP-15 (passing in docs/BUILD_LOG.md)
Recommended effort: medium
Status: approved (M70), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The app sends nothing on booking: confirmations and reminders come from the founder's own booking tool.
- Booking webhooks are verified on the raw body, deduplicated and order-independent; a reschedule is never treated as a cancellation.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/FEATURES.md rows F-S5-04, F-S5-10; docs/design/SCREENS_SPEC.md §2 step 9 (booking link), §5 Meetings
- docs/spec/DATA_MODEL.md §3d meetings, §4 Meeting state machine; docs/spec/GUARDRAILS_CODE.md GC-C3 (a booked meeting stops the sequence)
- docs/spec/AGENTS.md §5 step 6 (booking webhook → kit); Cal.com and Calendly webhook documentation (current versions)
Feature IDs covered: F-S5-04 (Must), F-S5-10. Guardrail IDs enforced: none (re-tests GC-C3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-16`. Every printed row becomes a test, committed and tagged before the code. Key rows: SEC-16, JOB-21, JOB-22, JOB-23 (signature checked on the raw body before parsing; unsigned Cal.com webhooks rejected; replays rejected by timestamp and delivery key), JOB-20 (reschedule = cancel + create in any order, handled as one reschedule), JOB-24, EM-66 (times stored in UTC with the attendee's zone; times in copy shown in the recipient's zone with the zone named), JOB-25 (bookings matched to the prospect by email, then by the booking link's tracking parameter; unmatched ones become an "unmatched meeting" item), JOB-26, JOB-27, JOB-29 (plan requirements checked at setup; a disabled subscription is detected and shown; unknown event shapes stored and flagged, not crashed on), SEC-15 re-test (rate limits).
</bug_guards>

<objective>
When a prospect books, the meeting appears in the app within 5 minutes, the sequence stops, and the founder's own calendar tool handles every message to the prospect.
</objective>

<scope>
In:
- Migrations: meetings (DATA_MODEL §3d) with RLS and isolation tests.
- Booking link setup step (registered in the BP-04a wizard, SCREENS_SPEC §2 step 9): Cal.com or Calendly link, checked for a working page; used by BP-15's meeting-request drafts.
- Webhook connection for Cal.com and Calendly (with the founder's own account; plan requirements explained) and a "Booked" button for any other tool.
- Booking capture (F-S5-10): created, rescheduled and cancelled events update the meeting record; booked meetings stop the sequence (GC-C3 re-test); same-day bookings trigger a kit within 15 minutes (the kit itself is BP-17).
- Matching to the prospect and an "unmatched meeting" item to link by hand.
- Webhook health: last event time, subscription status, plain warning when it stops.
Out (do NOT do): proposed slots (BP-26); meeting kits (BP-17); outcome cards (BP-17); any message to the prospect.
Be ambitious inside the scope: duplicate deliveries, out-of-order events, a reschedule across a DST change, a booking by a colleague of the prospect and a webhook secret rotation.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-16` row as failing tests; commit and tag `bp-16-tests-first`. → Gate: all fail for the right reason.
2. Booking link step and its use in reply drafts. → Gate: meeting-request drafts include the link.
3. Spike (Claude Code): read Cal.com's and Calendly's current webhook signature docs and verify a recorded test delivery from each on staging (header name, signed payload, timestamp tolerance); log the findings in BUILD_LOG. If a tool's format differs from the bug rows, record a D# (type: resolution) and adjust the verifier before step 4. → Gate: both recorded deliveries verify; a tampered one fails.
4. Signed webhooks for both tools, raw-body verification, dedupe, replay protection. → Gate: spoof and replay tests pass.
5. Meeting state machine with reschedule handling in any order. → Gate: every event-order permutation ends in the right state.
6. Matching, unmatched items, "Booked" button, webhook health. → Gate: F-S5-10 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| BOOK.link.save | Booking link field + Save | Owner, Admin | Setup step or Settings | Pastes a link and saves | "Link works" or the problem | workspaces.booking_url; audit row | Page not reachable: plain message; not saved |
| BOOK.webhook.connect | "Connect Cal.com" / "Connect Calendly" | Owner, Admin | Link saved | Follows the steps | "Connected · last event {time}" | Subscription and secret stored (Vault); audit row | Plan without webhooks: explains and offers the "Booked" button |
| BOOK.booked | "Booked" on an account or reply | Owner, Admin, Member (own) | Meeting agreed outside the tools | Picks date and time | Meeting created; sequence stopped | meetings row (booking_source manual); steps cancelled; audit row | Past date: refused |
| BOOK.unmatched.link | "Link to account" on an unmatched meeting | Owner, Admin | Unmatched meeting | Picks the account and person | Meeting moves to that account | meetings.account_id set; sequence stopped; audit row | – |
| BOOK.health.fix | "Reconnect" on a stopped webhook | Owner, Admin | No events and subscription disabled | Presses it | Steps to reconnect | Status updated | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a meeting-request reply When the draft is written Then it contains the founder's booking link (F-S5-04).
- Given a Cal.com or Calendly booking When the webhook arrives Then a meeting exists within 5 minutes, the account's sequence stops, and the app sends no email (F-S5-10, GC-C3).
- Given a cancel webhook Then the meeting is marked cancelled (F-S5-10).
- Given a reschedule delivered as cancel then create, or create then cancel Then the meeting ends as rescheduled with the new time and is never treated as lost (JOB-20).
- Given an unsigned or wrongly signed webhook, or a replay of an old one Then it is rejected and nothing changes (SEC-16, JOB-21, JOB-22).
- Given a booking by an address that matches no prospect Then an "unmatched meeting" item appears to link by hand (JOB-25).
- Given a same-day booking Then a kit job starts within 15 minutes (F-S5-10).
- Given a London attendee and a Los Angeles founder Then the meeting shows in the founder's zone and any time in reply copy names London time (EM-66).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-16-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-16 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
- Bug-register rows for BP-16 (home + also) with a passing test: 100% — `bugs_for.py BP-16 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-16-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
