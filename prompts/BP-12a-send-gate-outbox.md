# BP-12a: The send gate: canSend, counters, ramp, one sending device, domain guards
Serves: R2, R12, R23 | Decisions: D66, D84, D100, D101, D107, D108, D109, D115, D118 | Phase: P6 | Depends on: BP-11 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every email passes one `canSend()` gate no more than 60 seconds before the Gmail call (BP-03e outbox), inside one database transaction in the leader tab, in the exact GUARDRAILS_CODE order; any failed or UNKNOWN check keeps the item unsent with a named reason (fail closed, BR-10).
- Only the device holding the sending lock (BP-01b) sends, only inside a send session (BP-03e), and only with a verified backup in the last 24 h.
- No mailbox or domain ever exceeds 30 emails a day or its ramp, counting manual "Mark sent" too; real prospect email only on the production site (BR-6).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/GUARDRAILS_CODE.md §0, "One gate" order, GC-B1, B2, B3, B4, B6, GC-A7, GC-J5
- docs/spec/DATA_MODEL.md §3c (sends, send_counters, health_events, mailboxes, sending_domains), §5 (reserve_and_send(), can_send())
- docs/design/FEATURES.md rows F-S4-01, F-S4-04, F-S4-19; docs/design/SCREENS_SPEC.md §1 (Blockers), §4 (After Approve)
Feature IDs covered: F-S4-04, F-S4-19 (re-tests F-S4-01: manual sends count against the cap). Guardrail IDs enforced: GC-A7, GC-B1, GC-B2, GC-B3, GC-B4, GC-J5 (GC-B6 is BP-03e; re-tested here).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-12a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- JOB-01, JOB-02, JOB-04, JOB-05, JOB-07, JOB-09, CC-33: reservations and gate runs are idempotent; a cancelled item really stops; stale payloads are re-read; DB-114 and EM-69 re-tests (one sending device; reply checked right before).
- DB-30, DB-31, DB-32, DB-38, EM-03, EM-04, EM-05, EM-17, EM-18: caps reserved in one atomic statement with a fixed lock order (mailbox, then domain); a reservation without a send is released; quota 429s are not retried in a loop; Gmail's rolling limit is respected.
- CC-04, CC-20: every gate input fails closed; the gate order is one list in code, tested against GUARDRAILS_CODE.
- JOB-41, JOB-42: manual "Mark sent" passes the same caps and suppression checks and logs.
- JOB-11: only the production site sends real prospect email.
</bug_guards>

<objective>
Nothing ever goes out unless every rule says yes at that moment, and nothing ever goes over a limit — even with two tabs or two devices open.
</objective>

<scope>
In:
- Migrations (D450): send_counters, health_events, the pause columns `workspaces.paused_at` and `workspaces.paused_reason` (owner, health, kill; `mailboxes.paused_reason` already exists from BP-03e and takes the same values), and the paused_at, halted_at and daily_cap columns on `sending_domains` (the table comes from BP-11; BP-13 writes the health and halt flags, here they are created and fixture-tested), with constraints and upgrade fixtures.
- `canSend(item)` in the GUARDRAILS_CODE order (operator status flag via BP-09b's `src/lib/ops/operator-status.ts`, then kill switch → pauses → sending lock + send session + backup verified in 24 h → Owner identity (signed-in founder) → approval content hash → suppression → account stopped or new reply → open reply check → reply capture → legal identity and footer → email valid → region → domain authentication and health → cap → send window); each failure stored as the step's blocked reason in plain words. Pause and kill-switch flags are read from the primary database here; their controls are BP-12b.
- `reserve_and_send()`: atomic mailbox and domain counters (GC-B1, GC-B3, GC-J5), ramp 10 → +5 every 3 clean days → 30, lower-only edits, no carry-over of unused cap, ramp restart after a health pause, sequences pinned to one mailbox (GC-B4), every email counted including replies and Mark sent, LinkedIn not (GC-B2).
- Carry-over of work: approved items that miss today's cap go first tomorrow, and tomorrow's review queue offers that many fewer new drafts (F-S4-04).
- Wire canSend in front of the BP-03e outbox; place BP-03e's "Couldn't confirm this sent" card on Today.
- "Nothing can send yet" while any precondition is missing: no Gmail, no verified backup in 24 h, no legal identity, sending lock elsewhere (GC-A7 in v1; the pending-Owner and agency sign-off cases return in BP-32/BP-33).
- Domain guards (F-S4-19): counting per sending domain; a domain halt flag stops every mailbox on it within one cycle.
Out (do NOT do): scheduler, sequences, message builder, pause and kill-switch controls, send confirmation (BP-12b); unsubscribe (BP-11); the outbox and Gmail calls (BP-03e); bounces, complaints and health thresholds (BP-13).
Be ambitious inside the scope: two tabs and two devices racing for the last slot, a pause arriving between reservation and the Gmail call, a backup going stale mid-session.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-12a` row as failing tests; commit and tag `bp-12a-tests-first`. → Gate: all fail for the right reason.
2. Counters, ramp and `reserve_and_send()` with lock order. → Gate: property tests never exceed a cap under concurrency.
3. `canSend()` with every check in order and plain reasons. → Gate: each check's pass, fail and UNKNOWN tests pass.
4. Wire canSend before the BP-03e outbox; place the send_unknown card. → Gate: GC-B6 re-test passes through the gate; "Send again" on a send_unknown card is refused when canSend fails.
5. Manual Mark sent through the caps; carry-over; domain guards; the pending-Owner check in canSend (always passing in a one-founder workspace; exercised again in BP-32). → Gate: F-S4-01 cap, F-S4-04 and GC-A7 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SEND.cap.lower | Daily limit field (lower only) | Owner | Settings → Sending | Lowers it and saves | New limit shown | mailboxes.daily_cap; audit row | Above the ramp or 30: refused with the reason |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given day 1 of a mailbox When send #11 is due Then it waits; Given a mailbox at 30 for the day (Gmail and manual sends counted together) When send #31 is due Then it waits (GC-B1, F-S4-04).
- Given a manual-path mailbox on day 1 with 10 items marked sent When the Owner presses "Mark sent" on #11 Then it is refused with "Today's limit reached, send tomorrow" (F-S4-01, JOB-41).
- Given 5 approved items that missed today's cap Then they go first tomorrow and tomorrow's review queue offers 5 fewer new drafts; unused cap is never added to tomorrow (F-S4-04).
- Given 29 sends and 1 reply today When a follow-up is due Then it waits (GC-B2).
- Given a second mailbox on the same domain on its day 1 Then its cap is 10; Given two mailboxes on one domain at 15 each When send #31 on the domain is due Then it waits (GC-B3, GC-J5).
- Given mailbox A at its cap When its item is due Then it is never sent from mailbox B (GC-B4).
- Given Gmail accepts and the tab closes before saving Then, through the gate, exactly one email exists and BP-03e's reconcile marks it sent (GC-B6 re-test).
- Given a health pause Then the ramp restarts at 10 (GC-B1, GC-B3).
- Given no verified backup in the last 24 h, or the sending lock on another device, or no legal identity When an item is due Then nothing sends and "Nothing can send yet" names the missing item (GC-A7, DB-113, DB-114).
- Given two tabs and two simulated devices racing for the last slot of the day Then exactly one send happens (DB-30, DB-114).
- Given the operator status flag set to off Then canSend fails with the operator message (GC-I2 re-test).
- Given each canSend input returning UNKNOWN in turn Then the item stays unsent with that check's plain reason (CC-20).
- Given a domain whose halt flag is set (fixture) Then every mailbox on it stops within one cycle (F-S4-19).
- Given a workspace with 50 random approvals When the property test runs 10,000 reservations across concurrent tabs Then no cap or ramp rule is ever broken (DB-30). The 10,000 runs go against the pure reservation function and the same sequences against the real PGlite counters in batches of at least 500, with the test timeout declared in the test so it cannot flake under full-ladder load (D450).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-12a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-12a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 14/14 — pasted output.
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
