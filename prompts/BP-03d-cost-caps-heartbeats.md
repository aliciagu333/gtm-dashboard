# BP-03d: Agent platform 2: cost reservation, caps, cost meter, bulk estimate, job heartbeats
Serves: R10, R12, R31 | Decisions: D100, D108, D113, D115 | Phase: P6 | Depends on: BP-03a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Cost is reserved before it is spent: nothing runs past the workspace's hard daily cap, and a batch reserves its whole estimate at submit.
- Reply triage, opt-out handling and meeting kits keep running at the cap; only discovery, research and drafting stop.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/AGENTS.md §5 Cost cap; docs/OPS_COST.md §1–§2 (default cap $10 a day, instance cap $150 a day, per-account estimates)
- docs/spec/DATA_MODEL.md §3e cost_ledger; docs/spec/GUARDRAILS_CODE.md GC-G3; docs/design/FEATURES.md row F-S9-02
Feature IDs covered: F-S9-02. Guardrail IDs enforced: GC-G3.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03d`. Every printed row becomes a test, committed and tagged before the code. Key rows: AI-21, AI-22 (reserve before every call; batches reserve at submit), AI-23, AI-24, AI-25 (count cache tokens and price tiers; estimate with the live token-count endpoint), AI-15, AI-16, AI-17 (provider spend-limit and ramp errors are not retried blindly; schedulers don't all fire at 09:00), AI-27, AI-28, AI-29 (batch matching by custom_id; partial outcomes handled), SEC-43 (low-privilege users can't trigger costly jobs beyond their role), UI-05 (the meter re-renders after a change), JOB-43 (every scheduled job writes a heartbeat).
</bug_guards>

<objective>
The founder sets one daily spending limit and the app never goes over it, shows what each run will cost before it starts, and records a heartbeat for every scheduled job so silence can be detected.
</objective>

<scope>
In:
- Migration: cost_ledger and job_heartbeats with RLS and isolation tests.
- Reservation before each call (and the whole batch at submit), settlement after; 80% stops discovery, 100% stops research and drafting; triage, opt-outs and kits continue; instance safety cap from OPS_COST.
- Default daily cap from OPS_COST ($10), editable by the Owner and Admin.
- Estimate function and first bulk run capped at 10; a non-production test route that starts a bulk run (BP-05b adds the real button); stub job kind `discovery_test`.
- Settings → Cost meter (per day; "per meeting" shows a dash until meetings exist) with "View as table".
- Heartbeat rows for every scheduled job (the external watchdog that alerts is BP-09b).
Out (do NOT do): the watchdog (BP-09b); real research jobs (BP-05a).
Be ambitious inside the scope: two jobs racing for the last dollar, a batch that half fails and a cap lowered mid-run.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03d` row as failing tests; commit and tag `bp-03d-tests-first`. → Gate: all fail for the right reason.
2. cost_ledger, reservation and settlement. → Gate: race test for the last dollar passes.
3. Caps by job kind, instance cap. → Gate: GC-G3 and the 80% rule pass.
4. Estimate, first-bulk cap, test-only route. → Gate: an 11-account first run is capped at 10.
5. Cost meter UI. → Gate: design checks pass.
6. Heartbeats. → Gate: every scheduled job writes one.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETTINGS.cost.cap | Daily cost limit field + Save | Owner, Admin (Member: read-only value) | Settings → Cost | Enters an amount and saves | New limit shown; meter recalculates; status line "Saved" | workspaces.cost_cap_usd updated; audit row | Below today's spend: warning that research pauses now; invalid: field message |
| SETTINGS.cost.table | "View as table" on the cost chart | Owner, Admin, Member | Runs exist | Presses it | Table with the same daily values | None | No runs: empty state |
| BULK.estimate.confirm | "Start" on a bulk-run estimate (test-only route until BP-05b) | Owner, Admin, Member | A bulk run requested | Presses Start | Run starts; status line announces it | Cost reserved; run rows created | First run over 10 accounts: capped to 10 with the reason; over the cap: refused with the reason |
| BULK.estimate.cancel | "Cancel" on the estimate | Owner, Admin, Member | Estimate shown | Presses Cancel | Estimate closes | Nothing reserved | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a workspace at 100% of its daily cap When research is requested Then it stops and says in plain words that the daily cost limit was reached and when it resets; reply triage still runs (GC-G3, F-S9-02).
- Given 80% of the cap When a `discovery_test` job is due Then it pauses with a reason (F-S9-02).
- Given a first bulk run of 11 accounts When requested Then an estimate is shown and the run is capped at 10 (GC-G3, F-S9-02).
- Given two jobs that each need more than the remaining budget When they reserve at the same moment Then at most one runs and nothing is spent past the cap; a batch reserves its whole estimate at submit (AI-21, AI-22).
- Given instance-wide spend above the instance cap Then discovery pauses everywhere and Alicia is alerted (OPS_COST §2).
- Given a scheduled job When it runs Then its heartbeat row updates (JOB-43).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03d-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03d --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-03d (home + also) with a passing test: 100% — `bugs_for.py BP-03d --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-03d-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
