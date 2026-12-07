# BP-12a: The send gate: canSend, counters, ramp, one sending device, domain guards
Serves: R2, R12, R23 | Decisions: D66, D84, D100, D101, D107, D108, D109, D115, D118, D450 | Phase: P6 | Depends on: BP-11 (merged)
Recommended effort: high (the whole prompt is Tier 1: the send gate and caps)
Status: lean rewrite (Alicia's lean build mode, 2026-12-07, D459). Rare cases moved to docs/HARDENING_BACKLOG.md. Follow docs/TESTING_TIERS.md (D197).

## Objective
<objective>
Nothing goes out unless every rule says yes at that moment, and nothing goes over a limit, even with two tabs or two devices open.
</objective>

## Tier 1 rules this touches (condensed for the one-founder v1; docs/spec/GUARDRAILS_CODE.md wins)
**One gate.** The worker runs `canSend(item)` no more than 60 s before every Gmail call, inside one database transaction in the leader tab. It checks, in this order: kill switch → pauses → Owner seat and sign-off → Owner away → approval (content hash) → suppression → account stopped or new reply → open reply check → reply capture healthy → legal identity and footer → email valid → region → domain authentication and health → cap → send window (D100, DATA_MODEL §5). The operator status flag (`src/lib/ops/operator-status.ts`, BP-09b) comes first, and the `sending_device` check (sending lock + send session + backup verified in 24 h, GC-A7) sits right after pauses, as in the tests-ahead gate. If any check fails or is UNKNOWN, the item stays unsent and records a plain reason (fail closed, BR-10, CC-20). The order is one list in code, tested against this text.
- GC-A7: nothing sends while the Owner seat is pending (v1: no Gmail, no verified backup in the last 24 h, no legal identity, or the sending lock on another device) and the "Nothing can send yet" blocker names the missing item. Only the device holding the sending lock (BP-01b) sends, only inside a send session (BP-03e).
- GC-B1: each mailbox sends ≤30 a day. It starts at 10 and adds 5 every 3 clean days. The cap can be lowered, never raised past the ramp.
- GC-B2: every email counts (first touches, follow-ups, replies, manual "Mark sent"). LinkedIn does not.
- GC-B3: volume is also counted per sending domain. A new mailbox starts its own ramp at 10.
- GC-B4: no rotation. A sequence is pinned to one mailbox; if it is capped or paused, items wait.
- GC-B6 (BP-03e, re-tested here): the outbox row comes first; the Gmail call runs once; a timeout becomes send_unknown, never resent automatically; after a health pause the ramp restarts at 10.
- GC-J5: the daily cap carries no unused sends over; the per-domain cap is 30 a day across all its mailboxes.
- Real prospect email only on the production site (BR-6, JOB-11). Reservations are one atomic statement with a fixed lock order (mailbox, then domain); a reservation with no send is released; quota 429s are not retried in a loop.

## Build
- Migrations (D450, with upgrade fixtures): send_counters, health_events, `workspaces.paused_at` and `paused_reason` (owner, health, kill; `mailboxes.paused_reason` exists from BP-03e), and `paused_at`, `halted_at`, `daily_cap` on `sending_domains` (BP-13 writes the health and halt flags; here they are created and fixture-tested).
- `canSend(item)` with each failure stored as the step's blocked reason in plain words. Pause and kill flags are read from the primary database; their controls are BP-12b. Put it in `src/lib/send/gate.ts` (the tests-ahead tests import it from `@/lib/send/gate`) and add `src/lib/send/can-send.ts` re-exporting `canSend` (bp-13 to bp-15 tests import `@/lib/send/can-send`). Both paths must stay.
- `reserve_and_send()`: atomic mailbox and domain counters, ramp, lower-only edits, sequences pinned to one mailbox.
- The pending-Owner check is in canSend (always passing in a one-founder workspace; exercised again in BP-32).
- Wire canSend in front of the BP-03e outbox and place BP-03e's "Couldn't confirm this sent" card on Today ("Send again" is refused when canSend fails).
- Approved items that miss today's cap go first tomorrow and tomorrow's review queue offers that many fewer new drafts (F-S4-04). Manual "Mark sent" passes the same caps and suppression (JOB-41, JOB-42). A domain halt flag stops every mailbox on it within one cycle (F-S4-19).
- Contract row SEND.cap.lower (Tier 1): Settings → Sending daily limit, lower only; above the ramp or 30 is refused with the reason; writes mailboxes.daily_cap and an audit row.

## Must work
<acceptance_tests>
1. Day 1 of a mailbox: send #11 waits; a mailbox at 30 for the day (Gmail and manual together): #31 waits (GC-B1, F-S4-04).
2. Manual-path mailbox on day 1 with 10 items marked sent: "Mark sent" on #11 is refused with "Today's limit reached, send tomorrow" (F-S4-01, JOB-41).
3. 5 approved items that missed today's cap go first tomorrow, and tomorrow's review queue offers 5 fewer new drafts; unused cap is never added to tomorrow (F-S4-04).
4. 29 sends and 1 reply today: a due follow-up waits (GC-B2).
5. A second mailbox on the same domain on its day 1 has cap 10; two mailboxes on one domain at 15 each: send #31 on the domain waits (GC-B3, GC-J5).
6. Mailbox A at its cap: its item is never sent from mailbox B (GC-B4).
7. Gmail accepts and the tab closes before saving: through the gate, exactly one email exists and BP-03e's reconcile marks it sent (GC-B6).
8. A health pause restarts the ramp at 10 (GC-B1, GC-B3).
9. No verified backup in 24 h, or the sending lock on another device, or no legal identity: nothing sends and "Nothing can send yet" names the missing item (GC-A7, DB-113, DB-114).
10. Two tabs and two simulated devices racing for the last slot: exactly one send (DB-30, DB-114).
11. Operator status flag off: canSend fails with the operator message (GC-I2).
12. Each canSend input returning UNKNOWN in turn leaves the item unsent with that check's plain reason (CC-20).
13. A domain halt flag (fixture) stops every mailbox on it within one cycle (F-S4-19).
14. Property test: 50 random approvals, 10,000 reservations across concurrent tabs never break a cap or ramp rule (DB-30). Run against the pure reservation function, plus the same sequences on the real PGlite counters in batches of at least 500, with the timeout declared in the test (D450).
</acceptance_tests>

## Out of scope
Scheduler, sequences, message builder, pause and kill-switch controls, send confirmation (BP-12b); unsubscribe (BP-11); outbox and Gmail calls (BP-03e); bounces and health thresholds (BP-13). Moved to docs/HARDENING_BACKLOG.md: a pause arriving between reservation and the Gmail call and a backup going stale mid-session beyond what tests 9-10 already cover. EM-03/04/17/18 are Tier 1 home rows and stay tested (rolling 24 h window, no 429 retry loop, delayed 429s).

## Checks
<checks>
Write all Tier 1 tests (the 14 above and the `bugs_for.py BP-12a` rows) before the code; record the tests-first commit hash in docs/build-log/BP-12a.md (no tag). `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; `python3 scripts/bugs_for.py BP-12a --check`; CI runs the 3-browser e2e. Tests-ahead branch `tests-ahead/bp-12a` exists: use it; every test in it is Tier 1 and stays.
</checks>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-12a`: Tier 1 rows need a test, Tier 2 rows are a reviewer checklist (D197). Do not read BUG_PREVENTION.md whole.
</bug_guards>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 different approaches, then a fallback that still meets the requirement) and record the conclusion as a D#. If a test or rail is wrong, fix it with evidence and a D# (D140); never weaken a safety rule.
</on_failure>
