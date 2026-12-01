# BP-13b: Ops for sending: off-database suppression log, restore-then-kill-switch, uptime on unsubscribe and inbound, mail-provider disconnect drill
Serves: R12, R23, R25 | Decisions: D101, D107, D109, D113, D115 | Phase: P6 | Depends on: BP-13 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Opt-outs must survive any failure: an append-only suppression-event log outside the database, and the instance kill switch on after any restore until the log is replayed and counts match.
- The unsubscribe route and the inbound reply routes are watched from outside; if either fails for 5 minutes, Alicia is told.
- If the mail provider disconnects every inbox at once, sends pause with a named reason and nothing goes out until each Owner reconnects.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/BUG_PREVENTION.md rows DB-101, SEC-47, SEC-48; docs/OPS_COST.md incident playbook
- docs/spec/DATA_MODEL.md §3d (opt_out_events, suppression_global), §8 (opt-out survives everything)
- docs/spec/TOOL_CHOICES.md rows 1, 5, 6; docs/ops/RUNBOOK.md (from BP-09b)
Feature IDs covered: none (operations for sending). Guardrail IDs enforced: none directly (GC-D1 and GC-I2 re-tested).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13b`. Every printed row becomes a test or an ops check, committed and tagged before the setup. Key rows: DB-101 (off-database suppression log, restore drill, replay before any send), SEC-47 (uptime on the unsubscribe route; paid tier without auto-pause), SEC-48 (one action against the shared mail app disconnects every inbox: sends pause and Owners are told).
</bug_guards>

<objective>
No failure — a database restore, a broken route or the mail provider losing every inbox — can ever cause an email to someone who said stop, or go unnoticed.
</objective>

<scope>
In:
- Off-database suppression log: every suppress() call also appends a signed event to storage outside the database (object storage with write-once retention), within 1 minute.
- Restore flow: after any restore the instance kill switch turns on; a replay script applies every logged suppression newer than the restore point; sending resumes only when counts match; a quarterly restore drill script on staging.
- Uptime checks on the unsubscribe page, the one-click POST route and the inbound reply routes (webhook and forwarding), each alerting Alicia after 5 minutes of errors, with runbook entries.
- Mail-provider disconnect drill on staging: revoke every grant; check that sends pause with a named reason, Owners see "Reconnect your inbox", and nothing sends until each reconnects.
Out (do NOT do): product features; the unsubscribe and capture code itself (BP-11a/BP-11b/BP-13).
Be ambitious inside the scope: a restore to a point before 3 unsubscribes, a log write failing, an uptime check hitting a scanner-safe GET.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags) and `bugs_for.py BP-13b` row as failing tests or ops checks; commit and tag `bp-13b-tests-first`. → Gate: all fail for the right reason.
2. Suppression-event log outside the database. → Gate: each suppress() call appears in the log within 1 minute; a failed log write alerts.
3. Restore-then-kill-switch flow, replay script and drill. → Gate: staging drill restores and replays with matching counts.
4. **Human task (Alicia):** add the three uptime monitors in Better Stack using the guide. → Gate: a forced error on staging alerts within 5 minutes.
5. Mail-provider disconnect drill and runbook entries. → Gate: drill passes on staging.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI. Ops actions are scripted and logged.
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a staging backup at T0 and 3 unsubscribes after T0 When restored Then the kill switch is on until the off-database log is replayed, and all 3 are suppressed afterwards (DB-101).
- Given the off-database log write failing Then Alicia is alerted and the suppression itself still succeeds (DB-101).
- Given the unsubscribe route returning errors for 5 minutes Then Alicia is alerted (SEC-47).
- Given the inbound reply route returning errors for 5 minutes Then Alicia is alerted and capture turns BAD (SEC-47, GC-J1 re-test).
- Given the mail provider revokes every grant on staging Then sends pause with a named reason within 1 minute and every Owner sees "Reconnect your inbox" (SEC-48).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-13b-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-13b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 5/5 — pasted output.
- Bug-register rows for BP-13b (home + also) with a passing test: 100% — `bugs_for.py BP-13b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-13b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
