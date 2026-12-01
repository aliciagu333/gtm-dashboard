# BP-03d: Agent platform 2: cost estimate, daily cap per founder, cost meter, first-run limit
Serves: R10, R12, R31, R37 | Decisions: D100, D108, D118 | Phase: P6 | Depends on: BP-03a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The founder's own money is protected: an estimate before every bulk run, a hard daily cap checked before each call (not after), and a first bulk run of at most 10 accounts (GC-G3).
- The app never spends past the cap, including batches and parallel calls.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/AGENTS.md §00, §5 (cost cap, rate limits); docs/spec/GUARDRAILS_CODE.md GC-G3; docs/design/FEATURES.md row F-S9-02
- Anthropic pricing page (model prices, web search $10 per 1,000 searches, cache multipliers) read at build time into a versioned price table
Feature IDs covered: F-S9-02. Guardrail IDs enforced: GC-G3.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03d`. Every printed row becomes a test, committed and tagged before the code. Key rows: AI-21 and AI-22 (reserve before the call; batches reserve their whole estimate), AI-23 and AI-24 (cost from all usage fields and the right price tier), AI-25 (estimates use the token-counting endpoint, not a guess), AI-27, AI-28, AI-29 (parallel fan-out and batch results matched by custom id), AI-15 and AI-16 (Anthropic spend-limit errors are stops, not retries), JOB-43 (silent job death shows on the health line).
</bug_guards>

<objective>
Before any research costs the founder money they see what it will cost, and the app stops by itself at their daily limit and says why.
</objective>

<scope>
In:
- Migration: cost_ledger (reservation, settlement, run link) with an upgrade fixture.
- Versioned price table; cost computed from response usage fields (input, output, cache read, cache write, web search requests).
- Reservation before each call and the whole batch at submit; settlement after; 80% stops discovery, 100% stops research and drafting; triage, opt-outs and meeting kits continue.
- Default daily cap $3 (our rule: about the Max 5x monthly credit spread over a month), editable by the founder; a note recommending a spend limit in their Anthropic Console too.
- Estimate before every bulk action; first bulk run capped at 10 accounts; a test-only start route (BP-05b adds the real button).
- Settings → Cost: meter per day ("per meeting" shows a dash until meetings exist) with "View as table"; a health line showing job heartbeats (stale = warning).
Out (do NOT do): real research jobs (BP-05a); any server-side or shared cap (there is none).
Be ambitious inside the scope: two calls racing for the last cent, a batch that half fails, a cap lowered mid-run, a price change.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03d` row as failing tests; commit and tag `bp-03d-tests-first`. → Gate: all fail for the right reason.
2. cost_ledger, reservation and settlement. → Gate: race test for the last cent passes.
3. Price table and cost from usage fields. → Gate: AI-23 and AI-24 fixtures match hand-computed costs.
4. Caps by job kind, estimate, first-run cap, test-only route. → Gate: GC-G3 and the 80% rule pass.
5. Cost meter, table view and heartbeat health line. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETTINGS.cost.cap | Daily cost limit field + Save | Owner | Settings → Cost | Enters an amount and saves | New limit shown; meter recalculates; "Saved" | Cap updated; audit row | Below today's spend: warning that research pauses now; invalid: field message |
| SETTINGS.cost.table | "View as table" on the cost chart | Owner | Runs exist | Presses it | Table with the same daily values | None | No runs: empty state |
| BULK.estimate.confirm | "Start" on a bulk-run estimate (test-only route until BP-05b) | Owner | A bulk run requested | Presses Start | Run starts; status line | Cost reserved; run rows created | First run over 10 accounts: capped to 10 with the reason; over the cap: refused with the reason |
| BULK.estimate.cancel | "Cancel" on the estimate | Owner | Estimate shown | Presses Cancel | Estimate closes | Nothing reserved | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the daily cap reached When research is requested Then it stops before any call and says in plain words that the limit was reached and when it resets; reply triage still runs (GC-G3, F-S9-02).
- Given 80% of the cap When a discovery job is due Then it pauses with a reason (F-S9-02).
- Given a first bulk run of 11 accounts When requested Then an estimate is shown and the run is capped at 10 (GC-G3, F-S9-02).
- Given two calls that each need more than the remaining budget reserving at the same moment Then at most one runs and nothing is spent past the cap; a batch reserves its whole estimate at submit (AI-21, AI-22).
- Given a fixture response with cache reads, cache writes and 3 web searches Then the recorded cost equals the hand-computed cost from the price table (AI-23, AI-24, WEB-35).
- Given an Anthropic spend-limit error Then the run stops with a plain message and is not retried (AI-15, AI-16).
- Given a scheduled job whose heartbeat is older than twice its period Then the health line shows it as stopped (JOB-43).
- Given any control in the contract When used Then the screen and database change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03d-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03d --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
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
