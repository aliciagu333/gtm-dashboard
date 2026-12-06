# BP-12b: Scheduling while the app is open, sequences, message builder and threading, pause, kill switch, send confirmation
Serves: R2, R12, R23 | Decisions: D66, D84, D100, D101, D104, D107, D108, D115, D118 | Phase: P6 | Depends on: BP-12a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every email goes out in the recipient's working hours, one at a time, while the app is open in a send session, through BP-12a's canSend; a reply, opt-out, pause or kill switch stops what hasn't left yet.
- Pause and kill switch take effect within 1 minute and are read from the primary database, never a cache; the screen never says "Sending" while paused.
- An email that fails is shown as "Failed — not sent" and is never retried automatically.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/GUARDRAILS_CODE.md GC-B5, GC-I2, GC-C1 (re-test), GC-A2 (re-test)
- docs/spec/DATA_MODEL.md §3c (sequences, sequence_steps, sends), §4 Sequence step path
- docs/design/FEATURES.md rows F-S4-03, F-S4-10, F-S4-13, F-S4-15; docs/design/STAGE_PLAYBOOKS.md §5 (sequence and stop rules)
- docs/design/SCREENS_SPEC.md §1 (status strip, Blockers "Sending paused"), §4 (After Approve)
Feature IDs covered: F-S4-03, F-S4-10, F-S4-13, F-S4-15. Guardrail IDs enforced: GC-B5, GC-I2.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-12b`. Every printed row becomes a test, committed and tagged before the code. Key rows:
- DB-61, DB-62, DB-67, JOB-30, JOB-31, JOB-32, JOB-33, JOB-35, JOB-36, AI-45, UI-69: day boundaries and "3 clean days" in the mailbox's IANA zone; recipient zone from a sourced fact or HQ, never guessed; DST gaps and overlaps handled; weekends and holidays defined; random spacing never breaks the cap or the window; one clock.
- DB-47, UI-33, UI-54: pause and kill-switch flags read from the primary database; the UI never shows "Sending" while paused.
- EM-07, EM-08, EM-10, EM-11, EM-12, EM-19, EM-59, EM-60, EM-63, EM-64, EM-65, JOB-40: the final message is valid (base64url, CRLF, line and header limits, size), has exactly one recipient, threads follow-ups with Message-ID, In-Reply-To and References on the same mailbox, never reuses a Message-ID, keeps the footer in the plain-text part before any quoted text, and is re-checked for the footer after any signature or manual edit.
- JOB-13, JOB-14: scheduled jobs survive deploys and never double-fire.
</bug_guards>

<objective>
Approved sequences go out one email at a time, in each recipient's working hours, and stop the moment anything says they shouldn't — with the founder always able to see what will send next and why something is waiting.
</objective>

<scope>
In:
- Scheduler (F-S4-15, GC-B5), running in the leader tab while the app is open: due items wait for the next send session and are re-checked when the app reopens (JOB-44); recipient work hours Mon–Fri 08:00–18:00 local (our estimate), random spacing, HQ zone if the person's is unknown, otherwise wait and ask; re-check suppression, replies, staleness, region and pause just before hand-off; any human reply cancels the account's unsent steps (GC-C1 re-test). Each step shows its state in plain words, including "Failed — not sent" with the reason.
- Sequences (F-S4-13): 3–4 emails inside 4–7 touches from the stage template; step statuses through the DATA_MODEL path; an edit after approval blocks unsent steps (GC-A2 re-test); exactly one first touch per person (no second first touch, F-S2-13 re-test).
- Final message builder: MIME, headers (List-Unsubscribe mailto and the footer line from BP-11, our Message-ID and X-GTM-Id from BP-03e), footer in the text part, threading.
- Send confirmation (F-S4-03): recipient, first send time in their hours, mailbox, "today x of cap"; Undo until the first send; no recall claimed afterwards.
- Pause (F-S4-10) for the workspace and each mailbox, effective within 1 minute; the kill switch at operator (BP-09b status flag), workspace and mailbox levels (GC-I2); status strip "6 of 15 sends today · Next send 10:40" and "What sends next".
- Account guard (D169, D460): this prompt adds the guard for `approved → in_sequence` ("first step sent") to the Account trigger BP-05a built, with a test that the move happens exactly once, when the first step reaches `sent` (email) or `marked_sent` (LinkedIn); this prompt tests both through the guard, and BP-14 builds the LinkedIn Mark sent control, and is rejected before that. SEND.undo uses BP-09's `approved → awaiting_owner` Undo guard and is refused once a step has been sent.
- Unclear sends (D460): a step whose send ended `send_unknown` (BP-03e) is never retried by the scheduler; every later step of that account waits as `blocked` until the Owner decides on the BP-03e card (the scheduler only reads the decision).
- Pause and kill switch from any device (D460): only the device holding the sending lock sends, and a device without it is read-only (BP-01b). Pause (workspace or mailbox) pressed on a read-only device is appended to a separate add-only `pause` file in appDataFolder (never inside the lock file, so a lock renewal cannot overwrite it); the sending device re-reads that file every 30 seconds and before every send, applies it, and only it clears it (resume is pressed on the sending device); the sender then stops within 1 minute and the pressing device shows "Paused — {device} confirms within a minute". The operator flag is fail-closed (BP-09b).
Out (do NOT do): the gate, counters and outbox (BP-12a); the opt-out link (BP-11); bounces and health (BP-13); LinkedIn steps' copy flow (BP-14); reply triage (BP-15).
Be ambitious inside the scope: DST weekends, a recipient in a half-hour-offset zone, a pause mid-batch, a reply arriving one second before hand-off, the laptop asleep through a send window, an update arriving during a send session.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-12b` row as failing tests; commit and tag `bp-12b-tests-first`. → Gate: all fail for the right reason.
2. Scheduler with zones, windows, spacing and pre-hand-off re-checks. → Gate: GC-B5 and GC-C1 tests pass across DST.
3. Sequences and step statuses, including "Failed — not sent". → Gate: F-S4-13 and F-S4-15 tests pass.
4. Message builder with threading and footer checks. → Gate: every message fixture validates; follow-ups thread.
5. Pause, kill switch, confirmation with Undo, status strip, "What sends next". → Gate: GC-I2 and F-S4-10 stop sends within 1 minute, including a pause pressed on a second device.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SEND.pause.workspace | "Pause sending" | Owner | Sending active | Confirms | Blockers "Sending paused"; status strip shows Paused | workspaces.paused_at; scheduled steps blocked; audit row | – |
| SEND.resume.workspace | "Resume sending" | Owner | Paused by a person | Presses it | Sending resumes; next send time shown | paused_at cleared; audit row | Health pause: "Only {Owner} can resume, after the checklist" |
| SEND.pause.mailbox | "Pause this mailbox" | Owner | Settings → Sending | Confirms | Mailbox Paused | mailboxes.paused_reason; audit row | – |
| SEND.pause.crossdevice | "Pause sending" pressed on a device without the sending lock | Owner | Another device is sending | Confirms | "Paused — {device} confirms within a minute", then Paused | entry in the Drive pause file; sender sets workspaces.paused_at within 1 minute; audit row | Drive unreachable: "Couldn't reach Drive — open {device} and pause there" |
| SEND.undo | "Undo" on the send confirmation | Owner | Approved, first send not yet handed off | Presses it | Back in the queue as approved-not-scheduled | Steps unscheduled; audit row | First email already sent: "Already sent — it can't be recalled" |
| SEND.next.view | "What sends next" (status strip link) | Owner | Sending active | Opens it | Next sends with time, person and mailbox; blocked items with reasons | None | Nothing scheduled: empty state |
| KILL.operator | Operator status flag in `status.json` (BP-09b, not a product control) | Operator (Alicia, by commit) | Production | Sets sending "off" | Every open app shows "Sending stopped by the operator" at its next session check | None in founders' data | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a London recipient due at 03:00 London time Then it is sent at or after 08:00 London time on a weekday (GC-B5).
- Given 10 sends scheduled When the kill switch is set at operator, workspace or mailbox level Then 0 sends happen in the next minute (GC-I2).
- Given a step due in 30 seconds When the Owner presses "Pause sending" Then it does not send, and within 1 minute every screen shows Paused, never "Sending" (F-S4-10).
- Given a reply arriving after approval When step 2's hand-off comes Then step 2 is cancelled (F-S4-15, GC-C1).
- Given an approved account When its first step reaches sent (email) or marked_sent (LinkedIn) Then the account moves to in_sequence exactly once, and not before; Given Undo before the first send Then it returns to awaiting_owner (DATA_MODEL §4, D169).
- Given a step that ended send_unknown Then it is not retried and the account's later steps wait as blocked until the Owner decides on the card.
- Given two devices where device B holds no sending lock When the Owner presses "Pause sending" on B Then device A stops sending within 1 minute and neither device shows "Sending" (F-S4-10, DB-114).
- Given Gmail returns a permanent error (fault injected) Then the step shows "Failed — not sent" with the reason and is not retried (F-S4-15).
- Given an approved sequence When it runs Then 3–4 emails inside 4–7 touches go out, none unapproved, and an edit blocks the unsent steps (F-S4-13).
- Given a person who already has a first touch sent When another sequence is approved for them Then no second first touch is scheduled (F-S2-13).
- Given an approval Then the confirmation shows recipient, first send time in their hours, mailbox and "today x of cap", and Undo works until the first send (F-S4-03).
- Given a follow-up Then it carries In-Reply-To and References to the first email's Message-ID on the same mailbox and keeps its subject (EM-60).
- Given a signature or manual edit that removes the footer Then the message is blocked before hand-off (EM-65).
- Given 50 random approvals across time zones When the property test runs 10,000 schedules across DST changes Then no window rule is ever broken (JOB-33).
- Given the laptop asleep through a step's send window When the app reopens Then the step is re-checked (replies, suppression, region, staleness) and rescheduled into the recipient's next working window, never sent late at night (JOB-44, GC-B5).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-12b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-12b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
- Bug-register rows for BP-12b (home + also) with a passing test: 100% — `bugs_for.py BP-12b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-12b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
