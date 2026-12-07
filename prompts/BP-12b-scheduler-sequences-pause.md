# BP-12b: Scheduling while the app is open, sequences, message builder and threading, pause, kill switch, send confirmation
Serves: R2, R12, R23 | Decisions: D66, D84, D100, D101, D104, D107, D108, D115, D118, D460 | Phase: P6 | Depends on: BP-12a (merged)
Recommended effort: high (scheduler hand-off, pause, kill switch and the built message are Tier 1)
Status: lean rewrite (Alicia's lean build mode, 2026-12-07, D469). Rare cases moved to docs/HARDENING_BACKLOG.md. Follow docs/TESTING_TIERS.md (D197).

## Objective
<objective>
Approved sequences go out one email at a time, in each recipient's working hours, and stop the moment anything says they shouldn't. The founder can always see what sends next and why something is waiting.
</objective>

## Tier 1 rules this touches (verbatim)
- GC-B5: sends go out in the recipient's local work hours, Mon–Fri 08:00–18:00, randomly spaced. If the time zone is unknown, use HQ; if that is unknown too, wait and ask. The time zone comes from a sourced fact or HQ, never guessed by the AI (AI-45); IANA zones only.
- GC-C1: any human reply from anyone at the account, on any channel, stops all of the account's automated steps (cancelled before hand-off).
- GC-A2: one approval covers the account's whole sequence as shown (content hash). Any later edit voids approval for all unsent steps, which become blocked; the Owner re-approves.
- GC-I2: the kill switch works at the operator (`status.json` flag, BP-09b, fail-closed), workspace and mailbox level; it is checked in `canSend` and stops queued sends within 1 minute. Pause is read from the primary database, never a cache; no screen says "Sending" while paused (DB-47, UI-54).
- An email that fails is shown "Failed — not sent" and is never retried automatically. Exactly one first touch per person (F-S2-13). Every send goes through BP-12a's `canSend`.
- The built message is valid (base64url, CRLF, line and header limits, one recipient), carries List-Unsubscribe mailto and the footer in the plain-text part, threads follow-ups with our Message-ID, In-Reply-To and References on the same mailbox, never reuses a Message-ID, and is blocked before hand-off if a signature or manual edit removes the footer (EM-65).
- v1 has one founder per workspace (D118): every control is the Owner's.

## Build
- Scheduler in the leader tab while the app is open: due items wait for the next send session and are re-checked when the app reopens (JOB-44, a sleeping laptop never sends late at night); random spacing; re-check suppression, replies, staleness, region and pause just before hand-off. Each step shows its state in plain words including "Failed — not sent" with the reason.
- Sequences: 3–4 emails inside 4–7 touches from the stage template; step statuses via the DATA_MODEL path.
- Final message builder (MIME, headers, footer, threading) using BP-11's footer and opt-out line and BP-03e's Message-ID and X-GTM-Id.
- Send confirmation: recipient, first send time in their hours, mailbox, "today x of cap"; Undo until the first send (uses BP-09's `approved → awaiting_owner` guard; refused once a step has been sent: "Already sent — it can't be recalled").
- Pause for the workspace and each mailbox (effective within 1 minute), kill switch at the three levels, status strip "6 of 15 sends today · Next send 10:40" and "What sends next" (empty state when nothing is scheduled).
- Account guard: add `approved → in_sequence` to BP-05a's Account trigger, firing exactly once, when the first step reaches `sent` (email) or `marked_sent` (LinkedIn; BP-14 builds that control and the guard rejects it before then).
- A step that ended `send_unknown` (BP-03e) is never retried; later steps of that account wait as `blocked` until the Owner decides on the BP-03e card.
- Cross-device pause: only the sending-lock device sends; a device without it is read-only (BP-01b). Pause pressed there is appended to a separate add-only `pause` file in appDataFolder (never inside the lock file); the sending device re-reads it every 30 s and before every send, applies it, and only it clears it. The pressing device shows "Paused — {device} confirms within a minute"; Drive unreachable: "Couldn't reach Drive — open {device} and pause there".
- Contract rows (all Tier 1): SEND.pause.workspace (Blockers show "Sending paused", strip shows Paused, writes workspaces.paused_at, scheduled steps blocked, audit row), SEND.resume.workspace (clears paused_at, shows next send time, audit row; health pause: "Only {Owner} can resume, after the checklist"), SEND.pause.mailbox (mailboxes.paused_reason, audit row), SEND.pause.crossdevice, SEND.undo (steps unscheduled, audit row), SEND.next.view (next sends with time, person, mailbox; blocked items with reasons), KILL.operator (not a product control).

## Must work
<acceptance_tests>
1. A London recipient due at 03:00 London time is sent at or after 08:00 London time on a weekday (GC-B5).
2. 10 sends scheduled, kill switch set at operator, workspace or mailbox level: 0 sends in the next minute (GC-I2).
3. A step due in 30 seconds and the Owner presses "Pause sending": it does not send, and within 1 minute every screen shows Paused, never "Sending" (F-S4-10).
4. A reply arriving after approval cancels step 2 at hand-off (F-S4-15, GC-C1).
5. An approved account moves to in_sequence exactly once, when its first step reaches sent or marked_sent, not before; Undo before the first send returns it to awaiting_owner (DATA_MODEL §4, D169).
6. A step that ended send_unknown is not retried and later steps wait as blocked until the Owner decides.
7. Two devices, B without the sending lock: "Pause sending" on B makes A stop within 1 minute and neither shows "Sending" (F-S4-10, DB-114).
8. A permanent Gmail error (fault injected) shows "Failed — not sent" with the reason and is not retried (F-S4-15).
9. An approved sequence sends 3–4 emails inside 4–7 touches, none unapproved, and an edit blocks the unsent steps (F-S4-13).
10. A person who already has a first touch sent gets no second first touch from another approved sequence (F-S2-13).
11. The approval confirmation shows recipient, first send time in their hours, mailbox and "today x of cap", and Undo works until the first send (F-S4-03).
12. A follow-up carries In-Reply-To and References to the first email's Message-ID on the same mailbox and keeps its subject (EM-60).
13. A signature or manual edit that removes the footer blocks the message before hand-off (EM-65).
14. Property test: 50 random approvals across time zones, 10,000 schedules across DST changes never break a window rule (JOB-33).
15. Laptop asleep through a step's window: on reopen the step is re-checked (replies, suppression, region, staleness) and rescheduled into the next working window, never sent late at night (JOB-44, GC-B5).
</acceptance_tests>

## Out of scope
The gate, counters and outbox (BP-12a); opt-out link (BP-11); bounces and health (BP-13); LinkedIn copy flow (BP-14); reply triage (BP-15). Moved to docs/HARDENING_BACKLOG.md: half-hour-offset zones beyond the DST property test, a reply arriving one second before hand-off, an app update arriving during a send session, holiday calendars beyond Mon–Fri (weekends are Sat/Sun), pause mid-batch beyond tests 3 and 7.

## Checks
<checks>
Write all Tier 1 tests (the 15 above and the `bugs_for.py BP-12b` rows) before the code; record the tests-first commit hash in docs/build-log/BP-12b.md (no tag). `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; `python3 scripts/bugs_for.py BP-12b --check`; CI runs the 3-browser e2e. Tests-ahead branch `tests-ahead/bp-12b` exists: use it; all its tests are Tier 1 and stay.
</checks>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-12b`: Tier 1 rows need a test, Tier 2 rows are a reviewer checklist (D197). Do not read BUG_PREVENTION.md whole.
</bug_guards>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 different approaches, then a fallback that still meets the requirement) and record the conclusion as a D#. If a test or rail is wrong, fix it with evidence and a D# (D140); never weaken a safety rule.
</on_failure>
