# BP-03a: AI platform 1: founder's own key, model client and registry, local run log, local job queue, agent questions, rate limits
Serves: R2, R12, R31, R37 | Decisions: D100, D105, D107, D108, D118 | Phase: P6 | Depends on: BP-02 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Each founder's AI calls use their own Anthropic key, sent from their browser; the key is never in backups, logs, reports or our code, and Alicia's own key is used only in her own workspace (R37, SEC-52).
- Every model call goes through one model client that handles refusals, truncation, retired models and rate limits, and writes a masked run record; no agent gets a send tool.
- Jobs run only in the leader tab while the app is open; nothing assumes background work happened (JOB-44).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/AGENTS.md §00 (browser-first), §0 (rules), §1 (shared schemas), §2 (model tiers), §3 (agent_runs), §8; docs/spec/DATA_MODEL.md §0 (jobs, job_heartbeats), §3e (agent_runs, agent_questions)
- ARCHITECTURE_V2_INTEGRITY §1 item 9, §4 (laptop asleep), §7 (AI key protection)
- Anthropic docs: Messages API from the browser (CORS opt-in header `anthropic-dangerous-direct-browser-access`), errors and rate limits, Message Batches, model deprecations
Feature IDs covered: F-X-07. Guardrail IDs enforced: none directly (GC-I1 re-tested: every run recorded).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03a`. Every printed row becomes a test, committed and tagged before the code. Key rows: AI-01…AI-07 (refusal, truncation, context overflow, pause_turn, empty turns, non-text first block), AI-12 and AI-14 (pinned model IDs, retirement check), AI-18, AI-19, AI-20 and AI-71 (one retry layer with backoff, retry-after respected, at most 3 attempts), AI-65 (loop caps), AI-66 and AI-67 (side effects never re-run on retry), AI-68 (every run attributed), AI-72 (revoked key or no credit), SEC-52 (key never stored outside its store), JOB-44 and JOB-45 (jobs only while open; clock and time-zone changes), JOB-06, JOB-17, JOB-39, CC-19, DB-92, SEC-34.
</bug_guards>

<objective>
Any founder pastes their own Claude key once, and every agent in the product can then call Claude safely, cheaply and traceably from their browser — with clear messages when the key fails and no way for the key to leak.
</objective>

<scope>
In:
- Key store: a separate encrypted-at-rest local store (WebCrypto, non-exportable wrapping key) holding the founder's Anthropic key; masked display; "Test key" and "Remove key"; never included in backups, diagnostics or audit text.
- Model client: browser calls with the CORS opt-in header; model registry pinned by ID with tiers (AGENTS §2) and a startup check for retired IDs; structured output with code-side validation; handling of refusal, max_tokens truncation, context overflow, pause_turn and empty responses (AI-01…AI-07); one retry layer (exponential backoff with jitter, retry-after honoured, ≤3 attempts, per-founder concurrency of 2); Message Batches for large runs; prompt caching with a stable prefix (AI-26).
- Local run log (F-X-07): `agent_runs` with agent, model, prompt version, config version, tokens and cost from the response usage fields, outcome, masked inputs/outputs (emails and names hashed with the BP-01a helper); every draft and fact links to its run.
- Local job queue: `jobs` and `job_heartbeats` (DATA_MODEL §0) run by the leader tab; idempotency keys so a retried job never repeats a side effect; on open, overdue jobs are re-evaluated, never blindly run; one clock module; time-zone change detection.
- agent_questions service with expiry and a safe default that is never "send".
- **Human task (Alicia):** step 2.
Out (do NOT do): cost caps and the meter (BP-03d); research fetching (BP-03b); quarantine (BP-03c); any agent's actual prompts (their prompts).
Be ambitious inside the scope: a revoked key, a 529 storm, a model retired overnight, a laptop closed mid-job, and a clock change.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03a` row as failing tests, using the fake Anthropic; commit and tag `bp-03a-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** in the Claude Console, create an organization for development and link it to her Max plan's monthly API credits (claude.ai → Settings → Billing → API credits → Link organization); add **no card and no auto-reload** (if the Console asks for a payment method or a credit purchase at any point, stop and ask Alicia, R37); create an API key and paste it into the app's key screen on localhost (never into chat or git). Click-by-click guide. → Gate: "Test key" succeeds and the Console shows promotional credits, no payment method.
3. Key store with masking, test and remove. → Gate: SEC-52 scan passes.
4. Model client, registry and error handling. → Gate: AI-01…AI-07, AI-12 tests pass.
5. Retry layer, concurrency and batches. → Gate: AI-20 and AI-71 tests pass.
6. Run log with masking and links. → Gate: F-X-07 and DB-92 tests pass.
7. Job queue, heartbeats, overdue re-evaluation, clock module, agent questions. → Gate: JOB-44, JOB-45 and the safe-default test pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| KEY.save | Anthropic key field + "Save and test" | Owner | Settings → AI | Pastes a key and saves | "Key works ✓" with masked key | Key in the key store only; audit row without the key | Invalid: "This key didn't work"; no credit: "Your Anthropic account has no credit left" |
| KEY.remove | "Remove key" | Owner | Key saved | Confirms | "No key" state; research shows how to add one | Key deleted from the store; audit row | – |
| KEY.help | "How do I get a key?" | Owner | Settings → AI | Opens it | Short steps, including the free monthly credits on Max/Team plans | None | – |
| ASK.answer | Agent question buttons (generic component) | Owner | A question is open | Taps an answer | Question closes; status line | Answer saved; job continues; audit row | Expired: safe default applied (never send) |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a draft created by an agent Then it links to its run, and the run shows model, prompt version and cost (F-X-07).
- Given a planted key When backups, diagnostics, logs and audit rows are scanned Then no `sk-ant-` string appears (SEC-52).
- Given a refusal, a max_tokens truncation, a context overflow or an empty response Then each is recorded with a plain outcome and never treated as success (AI-01, AI-03, AI-04, AI-06).
- Given a retired model ID in the registry Then the app refuses to start research and names the model to replace (AI-12).
- Given 429s with retry-after Then requests pause for that time and never exceed 3 attempts; Given a 529 storm Then concurrency stays ≤2 and work resumes (AI-20, AI-71).
- Given a retried job whose first attempt already wrote a fact Then the fact is not duplicated (AI-66, JOB-01 re-test).
- Given a 401 or a no-credit error Then research pauses with the right plain message and nothing else breaks (AI-72).
- Given a run's inputs containing an email address and a name Then the run log stores them hashed (DB-92).
- Given the laptop asleep past a job's time When the app opens Then the job is re-evaluated before running (JOB-44).
- Given a time-zone change Then scheduled jobs are recomputed (JOB-45).
- Given an agent question that expires Then its safe default applies and it is never "send" (agent_questions).
- Given any control in the contract When used Then the screen and database change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 12/12 — pasted output.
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
