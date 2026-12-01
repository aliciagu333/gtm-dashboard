# BP-03a: Agent platform 1: jobs, model client, run log, masked tracing, cost cap
Serves: R2, R10, R12, R23, R31 | Decisions: D100, D101, D105, D107, D108 | Phase: P6 | Depends on: BP-02 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M65, D110) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every model call has an agent_runs row and a masked Langfuse trace; personal data (emails, names, phone numbers, message bodies) never leaves the app in traces, logs or job payloads.
- Cost is reserved before it is spent: nothing runs past the workspace's hard daily cap.
- No agent has a send, calendar-write or LinkedIn tool, and no request ever goes to linkedin.com, lnkd.in or a LinkedIn-derived vendor.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/AGENTS.md §0 Rules (all 9 + model tiers), §5 Orchestration and Cost cap, §9 names
- docs/spec/DATA_MODEL.md §1 (agents obey RLS), §3e rows agent_runs and cost_ledger, §8 (erasure deletes traces via agent_runs.person_ids)
- docs/spec/GUARDRAILS_CODE.md GC-G3; docs/DECISIONS.md D101 (Langfuse masked), D105, D108
- docs/design/FEATURES.md rows F-S9-02, F-X-07
Feature IDs covered: F-S9-02, F-X-07. Guardrail IDs enforced: GC-G3.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- AI-66, AI-20, JOB-03, AI-67: one retry layer only; each model call and each external write checkpointed by an explicitly scoped idempotency key; Replay never repeats a completed side effect (the send-specific rows JOB-01/02 are homed in BP-12).
- AI-01, AI-03, AI-04, AI-07, AI-12, AI-14: every response is checked for stop reason (refusal, max_tokens, context exceeded) before parsing; content blocks read by type; model IDs and parameters come from a registry checked against the Models API at boot and in CI.
- AI-15, AI-16, AI-17, AI-19: provider spend-limit and ramp errors are not retried blindly; stream errors after HTTP 200 are handled.
- AI-21, AI-22, AI-23, AI-24, AI-25: reserve the estimated cost before each call (a batch reserves its whole estimate at submit), settle to the actual cost after, count cache tokens and price tiers, estimate with the live token-count endpoint.
- AI-60, AI-61, AI-62, AI-63, DB-92, SEC-34: masking runs in the app on every field sent to Langfuse (input, output, metadata, span names, attributes, errors); job payloads and logs carry IDs only; traces flushed before a job ends; a test scans traces and logs for planted personal data.
- DB-12, DB-42, DB-43: jobs use the agent JWT, never the service role for tenant data; no session-level advisory locks through the transaction pooler; a set connection limit.
- JOB-43, AI-70: every scheduled job writes a heartbeat; opt-out handling never waits for a model call.
</bug_guards>

<objective>
Every later agent runs as a background job that is tenant-scoped, traced without personal data, retried safely and stopped by the founder's cost cap before any spend.
</objective>

<scope>
In:
- Trigger.dev project; jobs run with the agent JWT (RLS applies); per-environment keys and env-named schedule keys (rail BR-6); one concurrency queue per external source per AGENTS §5.
- Model client: tiers (Small, Mid, Large) → model IDs in a registry, checked against the Models API; stop-reason handling; typed content blocks; one retry layer.
- Migrations: agent_runs, cost_ledger, job_heartbeats (with RLS and the BP-01a isolation test).
- Langfuse self-hosted in Docker for development; app-side masking of every field; job payloads carry IDs only.
- Cost: reservation before each call and at batch submit, settlement after; 80% stops discovery, 100% stops research and drafting, triage, opt-outs and kits keep running; first bulk run capped at 10; Settings → Cost meter (per day; "per meeting" shows a dash until meetings exist); a non-production test route that starts a bulk run (BP-05 adds the real button); a stub job kind `discovery_test` standing in for the universe and watch-list jobs.
- Heartbeat rows for every scheduled job (the watchdog that alerts is BP-09b).
Out (do NOT do): fetching web pages (BP-03b); QX and fetchers (BP-03c); researcher, writers, reviewer (BP-05 to BP-07); any send path; a hosted Langfuse account.
Be ambitious inside the scope: handle timeouts, 429/529, refusals, truncation, crashes mid-run and two jobs racing for the last dollar of budget.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03a` row as failing tests; commit and tag `bp-03a-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** create an Anthropic API key and a free Trigger.dev account (click-by-click guide; she puts keys in `.env.local` herself, never in chat). CI uses recorded fixtures; only the live smoke test needs the key. → Gate: `pnpm smoke:model` returns one traced call.
3. Trigger.dev with the agent JWT, queues, env-named schedules. → Gate: a test job cannot read another workspace.
4. Model client, registry, stop-reason handling, retry layer, agent_runs. → Gate: refusal, truncation and retired-model tests pass.
5. Masking + Langfuse + ID-only payloads. → Gate: planted personal data appears in no trace, log or payload.
6. Cost reservation, caps, estimate, first-bulk cap, cost meter, test-only bulk route. → Gate: race test for the last dollar passes.
7. Heartbeats. → Gate: every scheduled job writes one.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETTINGS.cost.cap | Daily cost limit field + Save | Owner, Admin (Member: read-only value) | Settings → Cost | Enters an amount and saves | New limit shown; meter recalculates; status line "Saved" | workspaces.cost_cap_usd updated; audit row | Below today's spend: warning that research pauses now; invalid: field message |
| SETTINGS.cost.table | "View as table" on the cost chart | Owner, Admin, Member | Runs exist | Presses it | Table with the same daily values | None | No runs: empty state |
| BULK.estimate.confirm | "Start" on a bulk-run estimate (test-only route until BP-05) | Owner, Admin | A bulk run requested | Presses Start | Run starts; status line announces it | Cost reserved; run rows created | First run over 10 accounts: capped to 10 with the reason; over the cap: refused with the reason |
| BULK.estimate.cancel | "Cancel" on the estimate | Owner, Admin | Estimate shown | Presses Cancel | Estimate closes | Nothing reserved | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given every model call in the tests Then each has an agent_runs row with langfuse_trace_id, model and prompt_version, and no trace, log or job payload holds a raw email, phone number, person name or message body (F-X-07, D101).
- Given a model response with stop reason refusal or max_tokens, or a retired model ID When the client handles it Then nothing is parsed as success, the run records the reason, and CI's model-registry check fails for the retired ID (AI-01, AI-03, AI-12).
- Given a forced crash after a model call When the job retries Then the call is not billed twice and no row is written twice (AI-66).
- Given a workspace at 100% of its daily cap When research is requested Then it stops and says in plain words that the daily cost limit was reached and when it resets; reply triage still runs (GC-G3, F-S9-02).
- Given 80% of the cap When a `discovery_test` job is due Then it pauses with a reason (F-S9-02).
- Given a first bulk run of 11 accounts When requested Then an estimate is shown and the run is capped at 10 (GC-G3, F-S9-02).
- Given two jobs that each need more than the remaining budget When they reserve at the same moment Then at most one runs and nothing is spent past the cap; a batch reserves its whole estimate at submit (AI-21, AI-22).
- Given an agent job for workspace X When it queries workspace Y Then 0 rows.
- Given a scheduled job When it runs Then its heartbeat row updates (JOB-43).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03a-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
- Bug-register rows for BP-03a (home + also) with a passing test: 100% — `bugs_for.py BP-03a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-03a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
