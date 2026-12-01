# BP-03a: Agent platform 1: jobs, model client and registry, run log, masked tracing, agent questions
Serves: R2, R12, R23, R31 | Decisions: D100, D101, D105, D107, D108, D113, D114, D115 | Phase: P6 | Depends on: BP-02 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every model call has an agent_runs row and a masked Langfuse trace; personal data (emails, names, phone numbers, message bodies) never leaves the app in traces, logs or job payloads.
- No agent has a send, calendar-write or LinkedIn tool, and no request ever goes to linkedin.com, lnkd.in or a LinkedIn-derived vendor.
- Retries never repeat a side effect: one retry layer, explicit idempotency keys.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/AGENTS.md §0 Rules (all 9 + model tiers), §5 Orchestration, §9 names
- docs/spec/DATA_MODEL.md §1 (agents obey RLS), §3e rows agent_runs, agent_questions; §8 (erasure deletes traces via agent_runs.person_ids)
- docs/spec/TOOL_CHOICES.md row 7 (Langfuse Cloud EU with app-side masking, D114); docs/OPS_COST.md §3 (model use); docs/DECISIONS.md D101, D105, D113, D114
Feature IDs covered: F-X-07. Guardrail IDs enforced: none (GC-G3 is BP-03d).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- AI-66, AI-20, JOB-03, AI-67: one retry layer only; each model call and each external write checkpointed by an explicitly scoped idempotency key; Replay never repeats a completed side effect.
- AI-01, AI-03, AI-04, AI-07, AI-12, AI-14, AI-19: every response checked for stop reason before parsing; content blocks read by type; model IDs and parameters from a registry checked against the Models API at boot and in CI; stream errors after HTTP 200 handled.
- AI-60, AI-61, AI-62, AI-63, DB-92, SEC-34: masking in the app on every field sent to Langfuse (input, output, metadata, span names, attributes, errors); job payloads and logs carry IDs only; traces flushed before a job ends; a test scans traces and logs for planted personal data.
- DB-12, DB-42, DB-43: jobs use the agent JWT, never the service role for tenant data; no session-level advisory locks through the transaction pooler; a set connection limit.
- AI-70: opt-out handling never waits for a model call.
</bug_guards>

<objective>
Every later agent runs as a background job that is tenant-scoped, traced without personal data, retried safely, and can ask the founder a question with a safe default.
</objective>

<scope>
In:
- Trigger.dev project; jobs run with the agent JWT (RLS applies); per-environment keys and env-named schedule keys (BR-6); one concurrency queue per external source per AGENTS §5.
- Model client: tiers (Small, Mid, Large) → model IDs in a registry checked against the Models API; stop-reason handling; typed content blocks; one retry layer.
- Migrations: agent_runs, agent_questions (question, options, expires_at, safe_default — never "send"), each with RLS and the BP-01a isolation test.
- Langfuse Cloud EU (D114) with app-side masking of every field; job payloads carry IDs only.
- Agent-question service: create, answer, expire to the safe default; shown on Today from BP-08.
Out (do NOT do): cost reservation, caps and meter (BP-03d); fetching web pages (BP-03b); QX (BP-03c); any send path.
Be ambitious inside the scope: timeouts, 429/529, refusals, truncation and crashes mid-run.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03a` row as failing tests; commit and tag `bp-03a-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** install Docker Desktop (needed for the local database and tools); click-by-click guide. → Gate: `docker info` works.
3. **Human task (Alicia):** create an Anthropic API key; she puts it in `.env.local` herself, never in chat. → Gate: `pnpm smoke:model` returns one traced call.
4. **Human task (Alicia):** create a free Trigger.dev account and project; keys into `.env.local`. → Gate: a test job runs locally.
5. **Human task (Alicia):** create a Langfuse Cloud EU project; keys into `.env.local`. → Gate: a masked test trace appears.
6. Trigger.dev with the agent JWT, queues, env-named schedules. → Gate: a test job cannot read another workspace.
7. Model client, registry, stop-reason handling, retry layer, agent_runs, masking. → Gate: refusal, truncation, retired-model and planted-PII tests pass.
8. agent_questions service with expiry and safe defaults. → Gate: an expired question applies its safe default, which is never "send".
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI in this prompt (agent questions render from BP-08).
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given every model call in the tests Then each has an agent_runs row with langfuse_trace_id, model and prompt_version, and no trace, log or job payload holds a raw email, phone number, person name or message body (F-X-07, D101).
- Given a model response with stop reason refusal or max_tokens, or a retired model ID When the client handles it Then nothing is parsed as success, the run records the reason, and CI's model-registry check fails for the retired ID (AI-01, AI-03, AI-12).
- Given a forced crash after a model call When the job retries Then the call is not billed twice and no row is written twice (AI-66).
- Given an agent job for workspace X When it queries workspace Y Then 0 rows.
- Given an agent question that expires Then its safe default applies, and no question type has "send" as a default.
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
- Acceptance tests passed: 5/5 — pasted output.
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
