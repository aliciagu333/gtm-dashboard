# BP-16: Booking link and booking capture from confirmation emails
Serves: R21, R22, R32 | Decisions: D84, D99, D108, D112, D115, D118, D200 | Phase: P6 | Depends on: BP-15 (merged)
Recommended effort: high (the capture and the sequence stop are Tier 1; the link step and invitation suggestions are Tier 2)
Status: lean rewrite (D200, D511). Rare cases moved to docs/HARDENING_BACKLOG.md "Batch BP-16 to BP-20".

<objective>
When a prospect books, cancels or moves a meeting, the app knows within about a minute while it is open (or at the next open, before anything else is sent), the account's sequence stops, and the founder's own booking tool sends every message to the prospect.

</objective>

Feature IDs covered: F-S5-04 (Must), F-S5-10. Guardrail IDs enforced: none (re-tests GC-C3).

<bug_guards>
Run `python3 scripts/bugs_for.py BP-16`. Tier 1 rows (tests before code): JOB-20, JOB-23, JOB-24, JOB-25, JOB-26, JOB-29, EM-66.
</bug_guards>

## Tier 1 rules this touches (verbatim, never weaken)
- The app sends nothing on booking: confirmations and reminders come from the founder's own booking tool.
- No webhooks, no server (D118): bookings are read from the booking tool's confirmation, cancellation and reschedule emails in the founder's Gmail, during the same Gmail check that finds replies (BP-03e; gmail.readonly, no new scope). Code parses them; no AI reads them.
- A booking email counts only when Gmail's Authentication-Results show a DKIM pass for the booking tool's domain; anything else is at most a suggestion the founder confirms. A reschedule is never treated as a cancellation.
- GC-C3: a booked meeting stops the sequence. Every send already runs a fresh Gmail check first (EM-69), so a booking made while the app was closed stops the sequence before any further email goes out.
- v1 has one founder per workspace (D118): every control is the Owner's.

<acceptance_tests>
## Must work
Tier 1 (tests first, commit hash recorded in docs/build-log/BP-16.md; cloud cannot push tags):
1. A recorded Calendly or Cal.com "new booking" email while the app is open → a meeting exists within 2 minutes, the account's sequence stops, nothing is sent (F-S5-10, GC-C3).
2. A booking email that arrived while the app was closed → at next open, or when a send is due, the meeting is created first and the due step is cancelled (EM-69).
3. A cancellation email → meeting cancelled. A reschedule as cancel then new, new then cancel, or one reschedule email → one meeting, rescheduled, new time, never lost (JOB-20). The same email seen twice → one meeting (dedupe by message id and .ics UID).
4. A "New Event" email from a look-alike domain, or from the right domain without a DKIM pass → no meeting, nothing changes (JOB-23).
5. Booking by an address matching no prospect → an "unmatched meeting" item to link by hand; booking from the prospect's company domain → matched to that account and its sequence paused (JOB-25; match order: invitee email, domain, tracking parameter).
6. A London attendee and a Los Angeles founder → meeting shown in the founder's zone; times in reply copy name London time; stored in UTC with the attendee zone (EM-66, JOB-24).
7. A booking email in a changed format → stored with parse status "unknown format", flagged on the capture-health line, no guessed meeting (JOB-29).
8. The setup test booking does not arrive within 10 minutes → setup shows how to turn on the tool's booking emails, and the "Booked" button still works (JOB-26).
9. Account guard (D169): an account in `in_sequence` or `replied` moves to `meeting` with a history row when a non-cancelled meeting exists; an account with only a cancelled meeting does not move; a reschedule keeps `meeting`.

Tier 2 (written with the code):
10. A meeting-request reply draft contains the founder's booking link with that prospect's tracking parameter (F-S5-04).
11. A calendar invitation (any tool) with a known prospect as attendee → suggestion "Looks like a meeting with {name} — add it?"; no meeting until the Owner presses "Add it".
12. A same-day booking enqueues a `meeting_kit` job within 15 minutes; until BP-17 it waits with status "waiting for BP-17" and is not a heartbeat failure (D510).

</acceptance_tests>

## What to build
- Migrations: `meetings` and `booking_emails` (message id, tool, kind, parsed fields, parse status), with constraints and an upgrade fixture (BP-01a). DATA_MODEL §3d: `meetings(account_id, people, starts_at, booking_source, external_id, status)`, unique (workspace_id, external_id). Meeting states: booked → rescheduled → held / no_show / cancelled (no-show is BP-26's).
- Booking link step in the BP-04a wizard (SCREENS_SPEC §2 step 9): Cal.com or Calendly link, format check, "Open my link"; a tracking parameter per prospect; used by BP-15's meeting-request drafts.
- Capture inside the BP-03e Gmail check (no extra polling): sender domain AND DKIM pass; fields from the attached .ics first (UID, start, end, zone, attendees, METHOD), email text second.
- Meeting state machine, matching, unmatched items, invitation suggestions, "Booked" button (date, time, zone; past date refused).
- Capture health: "last booking email recognised" time; test booking at setup; plain warning when the link is in use but nothing recognised for 14 days.
- Fixtures (R37: build no accounts): redacted fixtures in tests/fixtures/booking/ for Calendly and Cal.com (new, cancel, reschedule; with and without the DKIM line; .ics and text), labelled "from docs". Open one non-blocking `needs-alicia` issue: she forwards one real new, cancelled and moved email per tool to swap in. `BOOK.capture.test` runs on the fake mailbox in CI. If a tool's documented email lacks usable data, record a D# and fall back to invitation suggestions plus "Booked" for that tool.

## Controls
Register each in tests/contracts/registry.json. Tier 1 (contract row + e2e asserting screen and database): BOOK.booked ("Booked": meeting created, steps cancelled, audit row), BOOK.suggest.accept, BOOK.unmatched.link (sequence stopped on link), BOOK.capture.test. BOOK.link.save and BOOK.health.fix change nothing outside the browser: tag `"tier": 2` (D511).

## Out of scope
Proposed slots (BP-26); meeting kits and outcome cards (BP-17); any message to the prospect; webhooks, servers or calendar write scopes; booking tools other than Calendly and Cal.com; DST-crossing reschedules, colleague bookings and Spam-folder bookings (backlog).

<checks>
## Checks
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR (paste command and output); `python3 scripts/bugs_for.py BP-16 --check`; extend tests/e2e/journey/founder-journey.spec.ts with the booking step. CI runs the 3-browser e2e.

</checks>

## When done
Reviewer agent (light for Tier 2, full for the Tier 1 parts) → docs/build-log/BP-16.md (tests-first hash, start and merge time) → docs/build_queue.json → one line in docs/BUILD_LESSONS.md if something would have saved time.

<on_failure>
If a test or rail is wrong, fix it with evidence and record a D# (D140); never weaken a safety rule.
</on_failure>
