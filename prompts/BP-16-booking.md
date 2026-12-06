# BP-16: Booking link and booking capture from confirmation emails
Serves: R21, R22, R32 | Decisions: D84, D99, D108, D112, D115, D118 | Phase: P6 | Depends on: BP-15 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The app sends nothing on booking: confirmations and reminders come from the founder's own booking tool.
- There are no webhooks and no server (D118): bookings are read from the confirmation, cancellation and reschedule emails the booking tool already sends to the founder's Gmail, during the same Gmail check that finds replies (BP-03e). No AI reads them; code parses them.
- A booking email counts only when Gmail's own Authentication-Results show a DKIM pass for the booking tool's domain; anything else is at most a suggestion the founder confirms. A reschedule is never treated as a cancellation.
- Every send already runs a fresh Gmail check first (EM-69), so a booking made while the app was closed stops the sequence before any further email can go out.
- v1 has one founder per workspace (D118): every control here is the Owner's.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S5-04, F-S5-10; docs/design/SCREENS_SPEC.md §2 step 9 (booking link), §5 Meetings
- docs/spec/DATA_MODEL.md §3d meetings, §4 Meeting state machine; docs/spec/GUARDRAILS_CODE.md GC-C3 (a booked meeting stops the sequence)
- ARCHITECTURE_V2_INTEGRITY §5 (reply checks: every 60 s while open, before each send, optional Reply watcher); the BP-03e Gmail adapter (gmail.readonly is already granted; no new scope)
- Calendly's and Cal.com's current host notification emails and their calendar (.ics) attachments (step 3 records real samples)
Feature IDs covered: F-S5-04 (Must), F-S5-10. Guardrail IDs enforced: none (re-tests GC-C3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-16`. Every printed row becomes a test, committed and tagged before the code. Key rows: JOB-23 (a forged booking email without a DKIM pass for the tool's domain never creates a meeting), JOB-20 (a reschedule sent as "cancelled" plus "new event" in either order ends as one reschedule), JOB-24, EM-66 (times stored in UTC with the attendee's zone; times in copy shown in the recipient's zone with the zone named), JOB-25 (matched by invitee email, then domain, then the booking link's tracking parameter; unmatched ones become an "unmatched meeting" item), JOB-26 (host notification emails turned off is detected by the setup test booking and by silence, and shown as a fix), JOB-29 (a changed email template is stored and flagged, never crashed on or guessed).
</bug_guards>

<objective>
When a prospect books, cancels or moves a meeting, the app knows within about a minute while it is open (or at the next open, before anything else is sent), the sequence stops, and the founder's own booking tool handles every message to the prospect.
</objective>

<scope>
In:
- Migrations: meetings (DATA_MODEL §3d) and booking_emails (message id, tool, kind, parsed fields, parse status) with constraints and an upgrade fixture (BP-01a).
- Booking link setup step (registered in the BP-04a wizard, SCREENS_SPEC §2 step 9): Cal.com or Calendly link (other tools allowed), format checked, "Open my link" for the founder to confirm it works; a tracking parameter added per prospect; used by BP-15's meeting-request drafts.
- Booking capture (F-S5-10) inside the BP-03e Gmail check (same history call, no extra polling): booking-tool emails (new, cancelled, rescheduled) identified by sender domain AND a DKIM pass in Authentication-Results; fields read from the attached .ics first (UID, start, end, time zone, attendees, METHOD), the email text second; parsing is code with recorded fixtures, never AI.
- Meeting state machine: created, rescheduled (cancel + new in any order within a 15-minute window, or a reschedule email), cancelled, no-show later (BP-26); booked meetings stop the account's sequence (GC-C3 re-test); same-day bookings enqueue a `meeting_kit` job within 15 minutes of the email being seen (the kit and the job's handler are BP-17; until then the job waits with status "waiting for BP-17" and is not counted as a failure by the heartbeat check, D181).
- Account guard (D169): the `replied / in_sequence → meeting` transition is accepted when a non-cancelled meeting exists for the account, and a cancelled-only account does not move (a reschedule keeps `meeting`).
- Other calendar invitations (any tool, text/calendar) whose attendees include a known prospect become a suggestion "Looks like a meeting with {name} — add it?" (one press), never an automatic meeting.
- "Booked" button for meetings agreed any other way.
- Matching to the prospect and an "unmatched meeting" item to link by hand.
- Capture health: a test booking during setup proves the emails arrive and parse; "last booking email recognised" time; a plain warning when the link is used in sends but no booking email has been recognised for 14 days ("Check that your booking tool emails you about new bookings").
Out (do NOT do): proposed slots (BP-26); meeting kits and outcome cards (BP-17); any message to the prospect; webhooks, servers or calendar write scopes.
Be ambitious inside the scope: the same booking email seen twice, cancel and new-event emails arriving in either order, a reschedule across a daylight-saving change, a booking by a colleague of the prospect, a forged "New Event" email from a look-alike domain, and a booking email that lands in Spam.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-16` row as failing tests; commit and tag `bp-16-tests-first`. → Gate: all fail for the right reason.
2. Booking link step, tracking parameter and its use in reply drafts. → Gate: meeting-request drafts include the link.
3. Fixtures (D181, R37: no accounts are created by the builder). Write redacted fixtures in tests/fixtures/booking/ for Calendly and Cal.com (new, cancel, reschedule; with and without the DKIM pass line; .ics and text) from each tool's published notification format, labelled "from docs"; record sender addresses, DKIM domains and fields in BUILD_LOG. Open a `needs-alicia` issue (not blocking): she forwards one real new, cancelled and moved booking email from each tool to be redacted and swapped in, and `BOOK.capture.test` runs against the fake mailbox in CI with those fixtures and is the live check on Alicia's own link at setup; it is never skipped. If a tool's documented email lacks usable data, record a D# (type: resolution) and fall back to calendar-invitation suggestions plus the "Booked" button for that tool. → Gate: every fixture parses to the right meeting; a fixture with the DKIM line removed is rejected.
4. Parser and identification inside the Gmail check, dedupe by message id and .ics UID. → Gate: forged and duplicate tests pass.
5. Meeting state machine with reschedule handling in any order. → Gate: every email-order permutation ends in the right state.
6. Matching, unmatched items, invitation suggestions, "Booked" button, capture health. → Gate: F-S5-10 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| BOOK.link.save | Booking link field + Save | Owner | Setup step or Settings | Pastes a link and saves | "Saved — open it once to check it works" with "Open my link" | workspaces.booking_url; audit row | Not a web address: plain message; not saved |
| BOOK.capture.test | "Make a test booking" | Owner | Link saved; Gmail connected | Books their own link with a test address | "Booking emails recognised" with the parsed time | booking_emails row (test); no meeting kept; audit row | Nothing in 10 min: steps to turn on the tool's booking emails; "Booked" button still works |
| BOOK.booked | "Booked" on an account or reply | Owner | Meeting agreed outside the tools | Picks date, time and zone | Meeting created; sequence stopped | meetings row (booking_source manual); steps cancelled; audit row | Past date: refused |
| BOOK.suggest.accept | "Add it" / "Not a meeting" on an invitation suggestion | Owner | Calendar invitation with a known prospect | Presses one | Meeting created and sequence stopped, or suggestion dismissed | meetings row (booking_source invitation) or dismissal; audit row | – |
| BOOK.unmatched.link | "Link to account" on an unmatched meeting | Owner | Unmatched meeting | Picks the account and person | Meeting moves to that account | meetings.account_id set; sequence stopped; audit row | – |
| BOOK.health.fix | "How to fix" on the capture warning | Owner | No booking email recognised for 14 days while the link is in use | Presses it | Steps for the founder's tool | None | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a meeting-request reply When the draft is written Then it contains the founder's booking link with that prospect's tracking parameter (F-S5-04).
- Given a recorded Calendly or Cal.com "new booking" email arriving while the app is open Then a meeting exists within 2 minutes, the account's sequence stops, and the app sends no email (F-S5-10, GC-C3).
- Given a booking email that arrived while the app was closed When the app opens, or a send is due Then the meeting is created before any send, and the due step is cancelled (F-S5-10, EM-69).
- Given a cancellation email Then the meeting is marked cancelled (F-S5-10).
- Given a reschedule delivered as cancel then new, new then cancel, or one reschedule email Then the meeting ends as rescheduled with the new time and is never treated as lost (JOB-20).
- Given the same booking email seen twice Then one meeting exists (JOB-20).
- Given a "New Event" email from a look-alike domain, or from the right domain without a DKIM pass Then no meeting is created and nothing changes (JOB-23).
- Given an invitation from any calendar with a known prospect as attendee Then a suggestion appears and no meeting exists until the Owner presses "Add it" (F-S5-10).
- Given a booking by an address that matches no prospect Then an "unmatched meeting" item appears to link by hand; Given a booking from the prospect's company domain Then it is matched to that account (JOB-25).
- Given a same-day booking Then a kit job starts within 15 minutes of the email being seen (F-S5-10).
- Given a London attendee and a Los Angeles founder Then the meeting shows in the founder's zone and any time in reply copy names London time (EM-66, JOB-24).
- Given a booking email in a changed format Then it is stored with parse status "unknown format", flagged on the capture health line, and no guessed meeting is created (JOB-29).
- Given the test booking fails to arrive in 10 minutes Then setup shows how to turn on the tool's booking emails and the "Booked" button (JOB-26).
- Given an account in sequence or replied When a meeting is created Then the account moves to meeting with a history row; Given only a cancelled meeting Then it does not (D169, JOB-20).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-16-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-16 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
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
