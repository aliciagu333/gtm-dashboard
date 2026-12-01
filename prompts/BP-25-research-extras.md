# BP-25: Research extras: buying-group view, snooze and follow, founder evidence, universe at scale, champion moves, disconfirming evidence
Serves: R2, R4, R35, R36 | Decisions: D87, D101, D110, D112, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-24 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Research at scale stays inside the daily cost cap and the free-source rate limits; the active queue never exceeds 4 weeks of sends.
- Champion moves and buying groups come only from the founder's own data and public non-LinkedIn sources.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S2-05, F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21
- docs/spec/AGENTS.md §3 agents 1 (universe builder) and 2 (watch-list refresher), §5 (pipeline, capacity, rate limits); docs/design/STAGE_PLAYBOOKS.md §8 (scale)
- docs/spec/DATA_MODEL.md §3b; docs/ROADMAP.md post-beta research tasks (watch-list refresh cost at 2,000 accounts; free-source rate limits as settings)
Feature IDs covered: F-S2-05 (Should: buying-group view), F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21. Guardrail IDs enforced: none (re-tests GC-G1, GC-G3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-25`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Re-test the BP-05a entity-resolution and BP-03b fetch rows at scale. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The research engine keeps a large, fresh pool of well-evidenced accounts so the founder's queue is always full of the right companies at the right moment, without extra cost or risk.
</objective>

<scope>
In:
- Agent 1 universe builder and agent 2 watch-list refresher (F-S2-17): 10k–50k universe from free sources, 500–2,000 watch list re-checked on a schedule sized to the cost cap, queue capped at 2–4 weeks of sends; source rate limits as settings; a cost report for watch-list refresh at 2,000 accounts.
- Buying-group view for Series A+ and enterprise sellers (F-S2-05 Should part): roles found and missing, ≥3 roles when available.
- Snooze until a signal or a date, and Follow with immediate or digest updates (F-S2-10, F-S2-15).
- Founder input as evidence (F-S2-14): existing users, waitlist, past wins and losses imported with source "founder".
- Champion graph from own data (F-S2-19): job moves from the founder's CRM or product user records, bounces and new-domain signups, team pages or press; a move into an ICP account creates a top-priority account.
- Disconfirming-evidence field on every card (F-S2-21), filled or "none found" before approval.
Out (do NOT do): paid enrichment (BP-30); any LinkedIn-derived source.
Be ambitious inside the scope: 50,000 companies, a registry outage, two champions moving to the same company, and a snoozed account whose trigger fires at 3 am.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-25` row; commit and tag `bp-25-tests-first`. → Gate: all fail for the right reason.
2. Universe builder and watch-list refresher with rate-limit settings and capacity sizing. → Gate: cost cap and queue limit hold at 50,000.
3. Snooze and Follow. → Gate: both fire on their triggers.
4. Founder evidence import and champion graph. → Gate: every move cites a non-LinkedIn source.
5. Buying-group view and disconfirming field. → Gate: approval blocked until the field is filled or "none found".
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ACCT.snooze | "Snooze" (until a new signal / until a date) | Owner | Account page | Picks an option | "Snoozed until …"; leaves the queue | accounts.snoozed_until or signal rule; audit row | – |
| ACCT.follow | "Follow" (now / in digest) | Owner | Account page | Picks timing | "Following" | Follow row | – |
| EVID.import | "Add your own evidence" (users, waitlist, wins, losses) | Owner | Settings → Your data sources | Imports | Rows listed with source "founder" | Evidence rows; audit row | Bad rows reported |
| GROUP.view | Buying-group section | Owner | Series A+ account | Opens it | Roles found and missing with sources | None | Fewer than 3 roles: says which are missing |
| DISCONF.set | "What argues against" field | Owner | Card before approval | Fills it or picks "none found" | Saved | Card updated | Empty: approval blocked |
| SCALE.settings | Source rate-limit settings | Owner | Settings → Research | Changes and saves | Saved | Settings; audit row | Above the published limit: refused |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given 50,000 companies Then the universe grows without exceeding the cost cap, the watch list is re-checked on schedule, and the active queue never exceeds 4 weeks of sends (F-S2-17).
- Given a Series A+ account Then the buying-group view shows ≥3 roles when available, each with a source (F-S2-05).
- Given a snoozed account When its trigger fires Then it returns (F-S2-10); Given a followed account Then its new signals appear at the chosen timing (F-S2-15).
- Given imported founder rows Then they appear as evidence with source "founder" (F-S2-14).
- Given a champion move Then it cites a non-LinkedIn source and creates a top-priority account when the new company fits the ICP (F-S2-19).
- Given a card without disconfirming evidence filled or "none found" Then approval is blocked (F-S2-21).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-25-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-25 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-25 (home + also) with a passing test: 100% — `bugs_for.py BP-25 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-25-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
