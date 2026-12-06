# BP-05b: Accounts screens: segment board, account list, ranking in words, bulk research start
Serves: R1, R2, R4, R28, R35 | Decisions: D79, D86, D99, D108, D111, D115, D118 | Phase: P6 | Depends on: BP-05a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Fit is always "Meets N of 10" (plus "Required n of n" at pre-seed); no percentage, score, probability or confidence anywhere, including chart axes and tooltips.
- Ranking is explained in words with its top 3 reasons; the order comes from verified-criteria count, then freshness and triggers, never a hidden number shown to the founder.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §5 Accounts (tabs, rows, sort, Mine / All, pre-seed hypothesis tab with Keep / Reframe / Kill, Series A+ tier filter), §7 role variants, §8
- docs/design/STAGE_PLAYBOOKS.md §3 (tie-breaks), §7 (keep / change / kill rules for the hypothesis tab)
- docs/spec/AGENTS.md §5 step 3 (research sized to capacity); research/AG-2-account-finding/ACCOUNT_SCORING.md (ranking priors; shown in words only)
- docs/spec/DATA_MODEL.md §3b (segments, accounts, account_fit), §6 permission rules (enforced by the action wrapper); docs/design/UI_COPY.md; docs/design/PERMISSIONS.md (Accounts rows)
Feature IDs covered: F-S2-01, F-S2-02, F-S2-03. Guardrail IDs enforced: none (re-tests GC-G3 through the bulk start).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-05b`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-59 (no percentage from chart or tooltip defaults), UI-62 and UI-93 (names with zero-width, bidi or right-to-left characters display and sort correctly), UI-55 (Back and Forward keep filters, tab and scroll), UI-70 (dates and numbers in the user's locale), SEC-31 and UI-67 (any export from this screen neutralizes formula cells).
Accounts has no export until BP-23, so SEC-31 and UI-67 are tested here on the shared CSV writer (`src/lib/ui/csv.ts`) that every export must use: every SEC-31/UI-67 prefix including full-width variants, every field quoted, and the round trip; this screen offers no other download path (D171). `tests/bugs/UI-92.test.ts` already exists from an earlier tag and must not change: put the 2,000-account list budget in a new file (e.g. `tests/bugs/UI-92.accounts.test.ts`).
</bug_guards>

<objective>
A founder opens Accounts and, within seconds, sees each customer type with its hypothesis and real counts, and a sortable list of accounts that says in plain words why each one is ranked where it is.
</objective>

<scope>
In:
- Accounts page: one tab per segment or hypothesis (2–4), plus a Lessons tab placeholder ("Lessons appear after your first replies", filled in BP-19).
- Segment board (F-S2-01): hypothesis, kill signal and pull-signal counts with denominators (replies, meetings, commitments — zero until later prompts feed them); pre-seed header with the keep/kill rule and, past the floor (2 batches, about 80 accounts), Keep / Reframe / Kill. The floor counts the segment's accounts that got a first touch (email sent or LinkedIn marked sent), against the pre-seed reframe floor in BP-04b's stage_rules (default 80); there are no sends before BP-12, so its tests use seeded fixtures (D171).
- Account list (F-S2-02): company, "Meets N of 10", reason to reach out, signal, evidence strength word, last contacted, owner, stage track; sort and filter on every column; default sort by fit; Series A+ tier filter.
- Ranking (F-S2-03): order from verified count, then freshness and triggers (stage tie-break), adjusted by outcomes later (BP-19 hook); each row's "Why this rank" shows its top 3 reasons in words.
- "Research more accounts" button replacing the BP-03d test-only route: estimate, first run capped at 10, then the run.
- Empty, loading and error states for every list; 320 px stacking.
Out (do NOT do): account page and people (BP-06); lessons content (BP-19); universe at scale (BP-25); exports (BP-23).
Be ambitious inside the scope: thousands of rows, long names, right-to-left names, ties, and a stage switch while the list is open.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-05b` row as failing tests; commit and tag `bp-05b-tests-first`. → Gate: all fail for the right reason.
2. Accounts page with tabs, segment board and pre-seed Keep / Reframe / Kill. → Gate: counts show denominators; Keep / Reframe / Kill appears only past the floor.
3. Account list with sorting, filters and tier filter (Mine / All is the Members' toggle, SCREENS_SPEC §5: it returns with BP-32 and stays in the permissions map, D171). → Gate: every column sorts and filters; seeded 2,000 accounts meet the performance budget.
4. Ranking with top-3 reasons in words. → Gate: no number appears for match or confidence anywhere (DOM scan).
5. Research-more button with estimate and caps. → Gate: GC-G3 re-test passes.
6. States, reflow, axe, keyboard. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ACCTS.tab | Segment tab | Owner | 2+ segments | Selects a tab | That segment's board and list; URL keeps the tab | None | One segment: no tabs, just the board |
| ACCTS.tab.lessons | Lessons tab | Owner | Any | Selects it | Placeholder text until BP-19 | None | – |
| SEG.decide | Keep / Reframe / Kill | Owner | Pre-seed, past the floor | Chooses one, confirms | Segment state chip updates; Undo | segments.state; audit row | Before the floor: hidden |
| LIST.sort | Column header sort | Owner | List shown | Clicks a header or presses Enter | Order changes; aria-sort updates | None | – |
| LIST.filter | Filter controls (owner, tier, strength, last contacted) | Owner | List shown | Sets a filter | Rows filtered; count shown; Back restores it | None | No rows: empty state with "Clear filters" |
| LIST.filter.clear | "Clear filters" | Owner | Filters set | Presses it | All rows | None | – |
| LIST.row | Account row | Owner | List shown | Opens a row | Account page (BP-06; until then a placeholder) | None | – |
| LIST.rank.why | "Why this rank" disclosure | Owner | Row shown | Expands | Top 3 reasons in words | None | – |
| RESEARCH.more | "Research more accounts" → estimate → Start / Cancel | Owner | Step 0 done | Presses it, then Start | Run starts; status line announces it | Cost reserved; run rows | Over the cap or first run over 10: capped or refused with the reason; step 0 missing: "Finish step 0 first" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a workspace with 3 segments When Accounts opens Then each segment shows its hypothesis, kill signal and counts with denominators (for example "0 replies from 40 accounts") (F-S2-01).
- Given the account list When any column is sorted or filtered Then the order or set changes accordingly, and no numeric score, percentage or confidence appears anywhere in the DOM, tooltips or chart labels (F-S2-02, UI-59).
- Given ranked accounts When "Why this rank" opens Then each shows its top 3 reasons in words (F-S2-03).
- Given a pre-seed segment past 2 batches (about 80 accounts) Then Keep / Reframe / Kill appears; before that it does not (SCREENS_SPEC §5).
- Given names with right-to-left text, zero-width characters or emoji When listed and sorted Then they display in the right order and sort predictably (UI-62, UI-93).
- Given filters set When the user opens an account and presses Back Then the same tab, filters and scroll position return (UI-55).
- Given a first "Research more accounts" request for 25 accounts Then the estimate shows and the run is capped at 10 with the reason (GC-G3 re-test).
- Given 2,000 seeded accounts When the list loads on the production build Then the performance budget holds (UI-92 re-test).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-05b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-05b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
- Bug-register rows for BP-05b (home + also) with a passing test: 100% — `bugs_for.py BP-05b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-05b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
