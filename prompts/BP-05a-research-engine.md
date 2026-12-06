# BP-05a: Research engine: step 0, stage rubric, researcher and verifier, tiers, dedupe
Serves: R2, R4, R28, R31, R35 | Decisions: D86, D97, D98, D100, D101, D104, D108, D115, D118 | Phase: P6 | Depends on: BP-04b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- "Meets N of 10" is counted by code from per-criterion checks with a resolving, dated source inside the criterion's window; never from a number the model reports, and never shown as a percentage or score.
- No research batch runs before the stage's step 0 is complete, and nothing researched here can reach a send: this prompt only fills criteria, tiers and evidence.
- All untrusted text goes through the BP-03c quarantine; the cost reservation (BP-03d) wraps every model and search call.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/STAGE_PLAYBOOKS.md §2 (criteria, disqualifiers, step 0, tiers), §3 (research method), §8 (scale)
- docs/spec/AGENTS.md §0, §1 (EvidenceCard, CriterionResult), §3 agents 3 (account researcher), 4 (criteria verifier), 16 (step-0 pattern extractor), §4 (stage configs), §5 (pipeline steps 1–4, rate limits)
- docs/spec/DATA_MODEL.md §3b (segments, step0_inputs, accounts, account_status_history, criterion_checks, workspace_dnc, people; agent_configs, icp_rubrics, icp_criteria from BP-04b; sources, evidence_claims from BP-03b), §3d (suppression_global), §5 is_suppressed(), the `account_fit` view, §4 Account state machine
- docs/spec/GUARDRAILS_CODE.md GC-J3, GC-C5; docs/design/SCREENS_SPEC.md §2 step 4 (step 0 screens); docs/DECISIONS.md D104 (fresh trigger vs stage window)
Feature IDs covered: F-S2-13, F-S2-16, F-S2-18, F-S2-20. Guardrail IDs enforced: GC-J3, GC-C5.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-05a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- AI-46, AI-09, AI-08, AI-10: N is computed by code from criterion_checks; model schemas use arrays of {criterion, state, card_ids}, never map objects; enum casing and string lengths are validated in code, not trusted from the API.
- AI-42: entity resolution by normalized domain, then registry ID; same-name companies, subsidiaries, rebrands and acquisitions never merge automatically (fuzzy matches go to a human question).
- DB-09, DB-36: upserts use ON CONFLICT on declared unique keys; unique keys that may hold NULLs use NULLS NOT DISTINCT or partial indexes.
- DB-96, SEC-32, UI-68, UI-18: the step-0 CSV import handles BOM, delimiters, encodings, huge files (streamed, never loaded whole into memory) and formula cells; rows are validated and reported, never silently dropped.
- SEC-33: no SQL built from strings; parameterized queries only.
</bug_guards>

<objective>
For any stage, the agents turn the founder's step 0 into a ranked set of accounts whose every met criterion is backed by a dated, resolving public source, tiered A–D by code, with no account ever counted 10 of 10 on stale or missing evidence.
</objective>

<scope>
In:
- Migrations: segments, step0_inputs, accounts, account_status_history, criterion_checks, workspace_dnc, people, `suppression_global` (the DATA_MODEL §3d name; per founder, hashed; kept by every deletion; D169) and `is_suppressed()`; link BP-03e's `sends` and `replies` to people and accounts (person_id, account_id; D162) (constraints, upgrade fixtures, backfills per DB-102); extend sources and evidence_claims only if needed (created in BP-03b); the `account_fit` integer view; the Account state machine trigger with history rows: every DATA_MODEL §4 transition is listed, and BP-05a builds the guards it can read (gates, N, required criteria, step 0, suppression, the 90-day recontact rule, parked on a disqualifier); a transition whose guard reads a table not built yet is rejected until the prompt that builds it adds the guard (DATA_MODEL §4, D169). Agent questions use the BP-03a service.
- Hashes (D169): `email_hash` and `domain_hash` = HMAC-SHA-256 with a per-founder random pepper created once and kept in the database (so every Drive backup and restore keeps hashes matching; never rotated, D101), over the lower-cased, trimmed email or the registrable domain. The pepper is not a secret like the Claude key and is not shown in the UI; the hashes stop casual reading of erased contacts, not a determined attacker holding a backup.
- Suppression check before research (GC-D3): `is_suppressed()` is called before any research of a person or domain; suppress() and its endpoints come in BP-11 and BP-13.
- Step 0 (F-S2-18) as a setup step registered in the BP-04a wizard: pre-seed hypothesis form with the example template; seed "mark 3–5 best and 3 lost customers" by typing names or CSV import, then agent 16 shows shared facts to confirm; Series A+ closed-won import (≥3 wins) and pattern. A trigger blocks any research batch without step 0 for the current stage.
- Rubric engine (F-S2-16): criterion checks per account per criterion (met / not met / unknown, unknown_stale when expired), freshness windows from the stage config, required criteria, disqualifier gates shown separately, founder override with a note (audited).
- Agent 3 (account researcher) with the three stage configs (AGENTS §4: order, sources, budgets, required criteria, tie-break), at least 2 counter-evidence searches, stop reasons, partial results never half-written to review.
- Agent 4 (criteria verifier): re-fetch, quote check (BP-03b), date in window, a Small-model yes / no / can't tell judge; mismatches become unknown and re-tier. The re-fetch is saved as a new stored snapshot (new source row) and the quote checker runs on that snapshot, never on a live page; the original card keeps its own snapshot and "seen on {date}" (WEB-32, D159, D170). Runs after agent 3 and daily on queued accounts (AGENTS §5 step 5) as a BP-03a job, so stale criteria are re-tiered before the Owner sees them.
- Stage switch (AGENTS §6, D170): after BP-04b's switch, un-approved accounts get the new rubric with new criteria as unknown (never not met), agent 4 re-checks them and they are re-tiered; a batch running at the switch stops at the next account and keeps its partial results with a stop reason.
- Tiers (F-S2-20): A = gates pass, N ≥ 7, fresh trigger (GC-J3: ≤30 days, 90 for regulation) → queued for Owner approval within 7 days (the queue itself is BP-08); B = N ≥ 7 without a fresh trigger; C = N 5–6; D = N < 5. Series A+ research depth 1:1 / 1:few / 1:many.
- Dedupe (F-S2-13): same normalized domain = same company; same person = email, then LinkedIn URL (founder-entered only), then name match as a question, never an automatic merge.
- Recontact rule (GC-C5): an ended or lost account returns to watch only with a new verified trigger at least 90 days later, never if suppressed.
- Test fixtures: synthetic companies and pages for all three stages (never the private Lane data, which stays in private/ for evals only).
Out (do NOT do): Accounts screens, segment board, ranking display (BP-05b); account page, people, Why writer, email verification (BP-06); universe at scale and watch-list refresher at scale (BP-25, F-S2-17); drafts and queue (BP-07, BP-08).
Be ambitious inside the scope: handle dead links, pages that change, conflicting sources, same-name companies, budget exhaustion mid-account and a stage switch mid-batch.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-05a` row as failing tests, plus synthetic fixtures for the three stages; commit and tag `bp-05a-tests-first`. → Gate: all fail for the right reason.
2. Migrations, `account_fit` view, Account state machine with history. → Gate: invalid transitions rejected; upgrade fixtures pass.
3. Step 0 screens, CSV import and agent 16; batch block without step 0. → Gate: step-0 tests pass for all three stages.
4. Rubric engine, windows, required criteria, disqualifiers, overrides. → Gate: N and "unknown" counts match hand-computed fixtures.
5. Agent 3 with stage configs, budgets and stop reasons. → Gate: every met criterion has a card inside its window; counter-searches logged.
6. Agent 4 verifier and re-tiering. → Gate: planted mismatched and stale cards become unknown.
7. Tiers, fresh-trigger rule, Series A+ depth, recontact rule, dedupe. → Gate: GC-J3 and GC-C5 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| STEP0.preseed.save | Hypothesis form (customer type, problem, evidence, keep/kill rule) + Save | Owner | Pre-seed, step 0 | Fills and saves | Step done; Blockers line clears | step0_inputs row; segment row with keep/kill rule; audit row | Missing keep/kill rule: field message |
| STEP0.seed.add | Add best or lost customer (type a name or domain) | Owner | Seed, step 0 | Adds one | Listed under Best or Lost | Founder-input rows | Duplicate domain: "Already added" |
| STEP0.import.csv | "Import CSV" | Owner | Seed or Series A+, step 0 | Picks a file | Preview: rows accepted, rows rejected with reasons | Nothing saved until Confirm | Bad encoding, formulas, huge file: each row reported; formulas stored as text |
| STEP0.import.confirm | "Confirm import" | Owner | Preview shown | Presses it | Counts shown; agent starts finding shared facts | Rows saved; run started; audit row | Cancel: nothing saved |
| STEP0.pattern.confirm | Confirm or edit each shared fact | Owner | Agent 16 finished | Confirms or edits | Step done | Confirmed facts saved; config version bumped | "Not true" removes the fact |
| CRIT.override | "Override" on a criterion, with note | Owner | Criterion shown (gallery fixture until BP-06) | Sets state and writes a note | Criterion shows "Overridden by {name}" | criterion_checks override fields; audit row | Empty note refused |
| DEDUPE.answer | "Same company?" / "Same person?" agent question: Yes / No | Owner | Fuzzy match found | Answers | Question closes | Merge or keep apart; audit row | Expired: safe default keeps apart |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a workspace without step 0 for its current stage When a research batch is requested Then it is refused with "Finish step 0 first" (F-S2-18).
- Given each stage's step 0 completed on fixtures When the batch runs Then the researcher follows that stage's order and budget and fills all 10 criteria as met, not met or unknown (F-S2-16, F-S2-18).
- Given an account whose 10 criteria all have resolving sources inside their windows Then it shows "Meets 10 of 10"; Given one source expired Then it shows "Meets 9 of 10 · 1 unknown"; no account ever shows 10 of 10 otherwise (F-S2-16).
- Given the model reports "10 criteria met" while only 7 checks have valid cards When N is computed Then N = 7 (AI-46).
- Given N ≥ 7, gates pass and a trigger 12 days old Then tier A; Given the same with a 45-day-old trigger Then tier B and the criterion still counts toward N (GC-J3, F-S2-20).
- Given N = 6 Then tier C; Given N = 4 Then tier D (F-S2-20).
- Given a pre-seed account missing a required criterion When tiered Then it is never tier A or B (F-S2-20).
- Given a sequence that ended 30 days ago When the account is re-queued Then it is rejected; Given a new verified trigger 95 days after the end Then it returns to watch; Given the person is suppressed Then never (GC-C5).
- Given two companies with the same name and different domains Then they stay separate; Given the same normalized domain Then they are one account; Given two people with the same name at different companies Then they stay separate (F-S2-13, AI-42).
- Given a planted card whose quote no longer appears on the page When the verifier runs Then the criterion becomes unknown and the account is re-tiered (agent 4).
- Given a CSV with a BOM, semicolons, a formula cell and 50,000 rows When imported Then it is streamed, the formula is stored as text and every rejected row is listed with a reason (DB-96, SEC-32).
- Given the budget runs out mid-account When the researcher stops Then partial results are saved with a stop reason, the account keeps its previous tier, and nothing reaches review (agent 3).
- Given two records for the same person (same email) When both are added to segments Then they are one person and only one first touch can ever be created for them (F-S2-13; re-tested at send in BP-12b).
- Given a suppressed email or domain When research is requested for that person Then it is refused before any fetch or model call (GC-D3).
- Given a seed workspace with researched un-approved accounts When the founder switches to Series A+ Then each gets the new rubric with new criteria as unknown, is re-checked by agent 4 and re-tiered, and no account is tiered on the old rubric (AGENTS §6, D170).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-05a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-05a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
- Bug-register rows for BP-05a (home + also) with a passing test: 100% — `bugs_for.py BP-05a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-05a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
