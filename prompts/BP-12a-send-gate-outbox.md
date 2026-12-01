# BP-12a: The send gate and outbox: counters, ramp, reserve_and_send, canSend, send worker, reconciliation, domain guards
Serves: R2, R12, R23 | Decisions: D66, D84, D100, D101, D107, D108, D109, D113, D115 | Phase: P6 | Depends on: BP-11b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every email passes one `canSend()` gate no more than 60 seconds before the provider call, in the exact GUARDRAILS_CODE order; any failed or UNKNOWN check keeps the item unsent with a named reason (fail closed, BR-10).
- An email is sent at most once: the `sends` outbox row and its send_key come first, the provider call runs once, and an unclear result becomes send_unknown — never an automatic resend.
- No mailbox or domain ever exceeds 30 emails a day or its ramp, counting manual "Mark sent" too; real email is sent only in production (BR-6).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/GUARDRAILS_CODE.md "One gate" order, GC-B1, B2, B3, B4, B6, GC-A7, GC-J5
- docs/spec/DATA_MODEL.md §3c (sends, send_counters, health_events, mailboxes, sending_domains), §5 (reserve_and_send(), can_send())
- docs/design/FEATURES.md rows F-S4-01, F-S4-04, F-S4-19; docs/design/SCREENS_SPEC.md §1 (Blockers), §4 (After Approve)
Feature IDs covered: F-S4-04, F-S4-19 (and the cap half of F-S4-01). Guardrail IDs enforced: GC-A7, GC-B1, GC-B2, GC-B3, GC-B4, GC-B6, GC-J5.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-12a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- EM-01, DB-33, JOB-01, JOB-02, JOB-04, JOB-05, JOB-08, CC-33: outbox row with send_key and a fixed Message-ID before the call; one call; reconcile via the Sent folder; a SENDING row older than the job's maximum duration becomes send_unknown; Replay never resends.
- DB-30, DB-31, DB-32, DB-34, DB-38, EM-03, EM-04, EM-05, EM-17, EM-18: caps reserved in one atomic statement with a fixed lock order (mailbox, then domain); a reservation without a send is released; quota 429s are not retried in a loop; Gmail's rolling limit is respected.
- CC-04, CC-20: every gate input fails closed; the gate order is one list in code, tested against GUARDRAILS_CODE.
- JOB-41, JOB-42: manual "Mark sent" passes the same caps and suppression checks and logs.
- JOB-11: only production sends real email.
</bug_guards>

<objective>
Nothing ever goes out unless every rule says yes at that moment, and nothing ever goes out twice or over a limit — even when the server crashes mid-send.
</objective>

<scope>
In:
- Migrations: sends, send_counters, health_events and the domain flags on sending_domains (written by BP-13; here created and fixture-tested), with row security and isolation tests.
- `canSend(item)` in the GUARDRAILS_CODE order (kill switch → pauses → Owner seat and sign-off → Owner away → approval content hash → suppression → account stopped or new reply → open reply check → reply capture → legal identity and footer → email valid → region → domain authentication and health → cap → send window); each failure stored as the step's blocked reason in plain words. Pause and kill-switch flags are read from the primary database here; their controls are BP-12b.
- `reserve_and_send()`: atomic mailbox and domain counters (GC-B1, GC-B3, GC-J5), ramp 10 → +5 every 3 clean days → 30, lower-only edits, no carry-over of unused cap, ramp restart after a health pause, sequences pinned to one mailbox (GC-B4), every email counted including replies and Mark sent, LinkedIn not (GC-B2).
- Carry-over of work: approved items that miss today's cap go first tomorrow, and tomorrow's review queue offers that many fewer new drafts (F-S4-04).
- The `sends` outbox and send worker (GC-B6): queued → sending → sent / failed_not_sent / send_unknown; one provider call; reconcile through the Sent folder; "Couldn't confirm this sent" Owner card with "It was sent" / "Send again" (a manual resend reuses send_key and Message-ID).
- "Nothing can send yet" while the Owner seat is pending or agency sign-off is missing (GC-A7).
- Domain guards (F-S4-19): counting per sending domain; a domain halt flag stops every mailbox on it within one cycle.
Out (do NOT do): scheduler, sequences, message builder, pause and kill-switch controls, send confirmation (BP-12b); unsubscribe (BP-11b); bounces, complaints and health thresholds (BP-13).
Be ambitious inside the scope: a crash at every point of the send path, two workers racing for the last slot, a pause arriving between reservation and the provider call.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-12a` row as failing tests; commit and tag `bp-12a-tests-first`. → Gate: all fail for the right reason.
2. Spike (Claude Code, staging test inbox): send 3 messages through the adapter with our own Message-ID and confirm the provider keeps it and the Sent-folder lookup finds each within 2 minutes; log results in BUILD_LOG. If it fails, record a D# (type: resolution) and use the provider's message id as the reconcile key. → Gate: spike result logged.
3. Counters, ramp and `reserve_and_send()` with lock order. → Gate: property tests never exceed a cap under concurrency.
4. `canSend()` with every check in order and plain reasons. → Gate: each check's pass, fail and UNKNOWN tests pass.
5. Outbox, send worker, reconciliation and the Owner card. → Gate: forced crash after the provider accepts gives exactly one email.
6. Manual Mark sent through the caps; carry-over; domain guards; pending-Owner blocker. → Gate: F-S4-01 cap, F-S4-04 and GC-A7 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SEND.cap.lower | Daily limit field (lower only) | Owner, Admin | Settings → Sending | Lowers it and saves | New limit shown | mailboxes.daily_cap; audit row | Above the ramp or 30: refused with the reason |
| SEND.unknown.decide | "It was sent" / "Send again" on "Couldn't confirm this sent" | Owner | send_unknown step | Chooses | Card closes; step marked | sends.proof_source owner_confirmed, or a resend with the same send_key; audit row | Found in Sent meanwhile: card closes itself |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given day 1 of a mailbox When send #11 is due Then it waits; Given a mailbox at 30 across 2 workspaces When send #31 is due Then it waits (GC-B1, F-S4-04).
- Given a manual-path mailbox on day 1 with 10 items marked sent When the Owner presses "Mark sent" on #11 Then it is refused with "Today's limit reached, send tomorrow" (F-S4-01, JOB-41).
- Given 5 approved items that missed today's cap Then they go first tomorrow and tomorrow's review queue offers 5 fewer new drafts; unused cap is never added to tomorrow (F-S4-04).
- Given 29 sends and 1 reply today When a follow-up is due Then it waits (GC-B2).
- Given a second mailbox on the same domain on its day 1 Then its cap is 10; Given two mailboxes on one domain at 15 each When send #31 on the domain is due Then it waits (GC-B3, GC-J5).
- Given mailbox A at its cap When its item is due Then it is never sent from mailbox B (GC-B4).
- Given the provider accepts and the worker crashes before saving Then exactly one email exists, the row becomes send_unknown, the Sent-folder check finds it and marks it sent (GC-B6).
- Given a health pause Then the ramp restarts at 10 (GC-B6).
- Given an invited Owner who hasn't accepted When an item is due Then nothing sends and "Nothing can send yet" shows (GC-A7).
- Given each canSend input returning UNKNOWN in turn Then the item stays unsent with that check's plain reason (CC-20).
- Given a domain whose halt flag is set (fixture) Then every mailbox on it stops within one cycle (F-S4-19).
- Given a workspace with 50 random approvals When the property test runs 10,000 reservations with concurrent workers Then no cap or ramp rule is ever broken (DB-30).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-12a-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-12a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 12/12 — pasted output.
- Bug-register rows for BP-12a (home + also) with a passing test: 100% — `bugs_for.py BP-12a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-12a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
