# BP-10: First value end to end + the 20-company benchmark
Serves: R1, R2, R4, R29, R36 | Decisions: D99, D105, D107, D110, D112, D115, D118 | Phase: P6 | Depends on: BP-09b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- First value shows real, sourced accounts and drafts within 5 minutes — and sends nothing: first-value drafts are previews with a placeholder footer that can never be queued.
- Every reason shown links to a source that resolves and contains its quote.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md row F-S1-06; docs/design/DESIGN_BRIEF.md (time to first value <5 min)
- docs/design/SCREENS_SPEC.md §2 (setup) and §4 (account card)
- docs/spec/AGENTS.md §5 (pipeline) and the agents from BP-03c to BP-07
- docs/spec/BUG_PREVENTION.md BR-12 (founder-day smoke, which this prompt switches on)
Feature IDs covered: F-S1-06. Guardrail IDs enforced: none (re-tests GC-F4, GC-G2, GC-G3 end to end).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-10`. Every printed row becomes a test, committed and tagged before the code. This prompt has no home rows; it re-runs every standing row end to end and switches on the BR-12 founder-day smoke in `verify:full`.
</bug_guards>

<objective>
A new founder pastes their website and, in under 5 minutes, sees 3 ranked accounts that fit their stage, each with at least 2 sourced reasons and a draft in their own voice — the product's first "wow" for the investor demo.
</objective>

<scope>
In:
- A fast path through the existing agents right after setup step 2: a small, budgeted research run (first bulk cap and cost reservation apply) that returns the first 3 accounts as they finish, streaming into Today with progress shown in words.
- Each account: rank, at least 2 sourced reasons, and a preview draft with the placeholder footer "added at setup".
- `tests/first_value/`: 20 public companies of different stages and industries (no private data), with recorded fixtures for CI and a live benchmark script measuring p90 time to 3 accounts.
- The founder-day smoke script (BR-12) on the fakes: sign in with Google → backup verified → setup → first value → review → approve → send to a test recipient (BP-12b completes the send leg; until then it stops at approval) → reload and confirm everything is still there — added to `verify:full` on Chromium and WebKit.
- A live benchmark run uses Alicia's own key and Max credits only, with a hard budget printed before it starts (R37). Threads in the cloud have no key, so the builder's gate is the recorded-fixture run on the fake clock (p90 under 5 minutes, 20 of 20 produce 3 accounts or a plain reason) plus the printed budget; the live run is a script Alicia starts herself, tracked on a needs-alicia issue the builder opens, and BUILD_LOG records "passing; live p90 pending" until she has (D430).
Out (do NOT do): any real send; new agents; demo polish (pre-demo design pass).
Be ambitious inside the scope: slow sites, a site that blocks robots, a one-page site, a services company, and a founder who switches stage right after first value.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and the benchmark harness; commit and tag `bp-10-tests-first`. → Gate: all fail for the right reason.
2. Fast path with streaming results and progress in words. → Gate: first account appears before the rest finish.
3. Preview drafts that can never be queued. → Gate: queue refusal test passes.
4. Benchmark set, fixture run and live script (Alicia's credits, budget shown first). → Gate: fixture-run p90 <5 min on the 20 companies; the live script prints its budget and refuses to start without the founder's key; the live p90 gate is closed by Alicia's run (D430).
5. Founder-day smoke in `verify:full`. → Gate: it runs on every later prompt.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| FV.open | First-value account card | Owner | Accounts arriving | Opens one | Account card with reasons, sources and the preview draft | None | Fewer than 3 found: says how many and what was tried |
| FV.source | Source link on a reason | Owner | Card open | Opens it | Source page in a new tab | None | – |
| FV.continue | "Continue setup" | Owner | First value shown | Presses it | Next setup step (inbox, legal) | None | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given each of the 20 benchmark companies When the recorded-fixture benchmark runs Then the 90th-percentile time to 3 ranked accounts with drafts is under 5 minutes; and When Alicia runs the live script with her own key Then the same p90 holds within the printed budget (F-S1-06, D430).
- Given every reason shown in first value Then its source URL resolves and the quote is on the page (F-S1-06, GC-F4).
- Given a first-value draft When anyone tries to queue or approve it Then it is refused until the real footer exists (F-S3-02 re-test).
- Given a site that blocks robots or is a one-page site Then first value explains what it could and couldn't read and still shows what it found, or says plainly why it found nothing.
- Given the founder-day smoke Then it passes end to end on the production build and runs in every later `verify:full` (BR-12).
- Given a founder who changes stage right after first value Then the shown accounts are re-ranked or re-checked for the new stage and no stale reason stays on screen (stage-switch re-check, D170).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-10-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-10 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-10 (home + also) with a passing test: 100% — `bugs_for.py BP-10 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-10-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
