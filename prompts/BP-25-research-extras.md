# BP-25: Research extras: buying-group view, snooze and follow, founder evidence, universe at scale, champion moves, disconfirming evidence
Serves: R2, R4, R35, R36 | Decisions: D87, D101, D110, D112, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-24 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Research at scale stays inside the daily cost cap and the free-source rate limits; the active queue never exceeds 4 weeks of sends.
- Champion moves and buying groups come only from the founder's own data and public non-LinkedIn sources.
- Imported users, waitlist rows and champions are personal data: they join export and erase_person (BP-23), pass `is_suppressed()` before anything is created from them, and never become a sendable contact except through BP-06's contact finder, the region gate and Owner approval (D580).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S2-05, F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21
- docs/spec/AGENTS.md §3 agents 1 (universe builder) and 2 (watch-list refresher), §5 (pipeline, capacity, rate limits); docs/design/STAGE_PLAYBOOKS.md §8 (scale)
- docs/spec/DATA_MODEL.md §3b; docs/ROADMAP.md post-beta research tasks (watch-list refresh cost at 2,000 accounts; free-source rate limits as settings)
Pre-flight D580–D584 (this prompt's plan fixes). Feature IDs covered: F-S2-05 (Should: buying-group view), F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21. Guardrail IDs enforced: none (re-tests GC-G1, GC-G3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-25`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Re-test the BP-05a entity-resolution and BP-03b fetch rows at scale. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The research engine keeps a large, fresh pool of well-evidenced accounts so the founder's queue is always full of the right companies at the right moment, without extra cost or risk.
</objective>

<scope>
In:
- Migrations (D580; none of these exist in DATA_MODEL §3b or an earlier prompt), each with constraints and an upgrade fixture (BP-01a): `account_follows` (account_id, timing now/digest, created_at; unique per account), `champion_moves` (person_name, from_account/domain, to_domain, source_id, detected_by, status new/confirmed/dismissed), `source_limits` (host key, per_minute, per_day; default and published maximum per source), `founder_imports` (kind users/waitlist/wins/losses, file hash, row counts, imported_at); columns `accounts.snooze_signal` (bool: "until a new signal"; `snoozed_until` already exists), `accounts.top_priority_reason` (null / champion_move / referral, set here and reused by BP-26) with `top_priority_at`, and `account_hypotheses.against_none_found` (bool) + `against_none_note`. DATA_MODEL §3b is updated in the same PR as this pre-flight.
- Agent 1 universe builder and agent 2 watch-list refresher (F-S2-17), under the browser-first rules: jobs run only in the leader tab while the app is open (JOB-44), so "on schedule" means oldest-checked-first runs while open and a bounded catch-up at the next open, never a promise of work at 3 am; fetching is Claude web search and fetch with the founder's own key (AGENTS §00). 10k–50k universe rows from free sources and founder imports, a 500–2,000 watch list, queue capped at 2–4 weeks of sends. Universe discovery stops at 80% of the daily cap and watch-list refresh and research at 100% (DATA_MODEL cost_ledger rule; BP-03d ledger), partial results kept. Universe rows are light (domain, name, registry ids, cheap fields) and stay out of the Accounts list render: Accounts lists watch and above, the universe is a count plus a paged search (50 per page), so BP-05b's 2,000-account budget (UI-92) still holds with 50,000 universe rows.
- Source rate limits as settings (SCALE.settings): Companies House 600 per 5 minutes and EDGAR 10 per second as the published maximums (ROADMAP), stored in `source_limits` and read by BP-03b's client (`perHostLimit`); a value above the published maximum is refused. Web fetch cannot set our User-Agent, so the EDGAR declared-agent rule cannot be met through it; EDGAR is paced at or below its ceiling and the first live check is logged in BUILD_LOG (D581). A cost report for refreshing 2,000 watch-list accounts, computed from BP-03d's real usage ledger (AGENTS §2 per-run costs are token guesses) and shown before the founder raises the watch list above 500.
- Buying-group view for Series A+ and enterprise sellers (F-S2-05 Should): roles found and missing, ≥3 roles when available, each with a source; built on BP-06's contact finder, no second finder.
- Snooze until a signal or a date, and Follow (F-S2-10, F-S2-15). Snooze is offered only before approval (universe, watch, queued, awaiting_owner) and blocks approval while it lasts, so canSend and the sequence state machine are untouched (D582). "New signal" means a dated source with `sources.signal` set and published after the snooze; the check runs at open and after each refresh, and an expired or fired snooze returns the account with a visible reason. Follow "immediately" is an in-app notification plus the browser notification while the app is open, "digest" joins BP-23's digest; neither adds an email outside BP-23's fixed real-time list and the digest, and the notification lint (own address only, D116/D118) still applies.
- Founder input as evidence (F-S2-14): CSV import of existing users, waitlist, past wins and losses, `sources.provenance = founder_input`, evidence source "founder"; bad rows reported by row number; formula-prefixed cells neutralised on the way in (SEC-31 writer in reverse), rows capped (50,000) and parsed off the main thread; suppressed addresses are skipped and named.
- Champion graph from own data (F-S2-19): only these inputs, none of them LinkedIn: the founder's imported customer or user list (a person now at a new company domain), a bounce on a known champion (BP-13 health events) followed by a new-domain sign-up, and team pages or press read through the quarantined extractor. Each move row cites its source; the founder confirms or dismisses it (CHAMP.review); a confirmed move into an account that fits the ICP sets `top_priority_reason = champion_move`, which sorts above tier A in Accounts and Today. Two champions moving to the same company make one account with two move rows.
- Disconfirming-evidence field (F-S2-21): agent 3 already returns `disconfirming[]` or "none found" and runs at least 2 counter-evidence searches; "none found" is accepted only when those searches are logged, or the founder writes a note (`against_none_note`). The guard is a database rule on queued → awaiting_owner and on approval (D583): no awaiting_owner and no `approve_sequence()` without `against_claim` or `against_none_found`. Upgrade: accounts already approved or in sequence are untouched; accounts already awaiting_owner show "One more answer needed" and are held back from bulk approve with that reason.
Out (do NOT do): paid enrichment (BP-30); any LinkedIn-derived source; a CRM connector (the CSV import is the v1 path, R37); background work while the app is closed.
Be ambitious inside the scope: 50,000 companies, a registry outage, two champions moving to the same company, a snoozed account whose trigger date passes while the app was closed (it returns at the next open, once), a waitlist row that is already suppressed, and a CSV of 50,000 rows with formula cells.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-25` row; commit and tag `bp-25-tests-first`. → Gate: all fail for the right reason.
2. Migrations and upgrade fixtures; DATA_MODEL §3b matches. → Gate: constraints and fixtures pass.
3. Universe builder and watch-list refresher with rate-limit settings, 80% and 100% cost stops, capacity sizing and the cost report. → Gate: cost cap and queue limit hold at 50,000 and the Accounts budget holds.
4. Snooze and Follow. → Gate: both fire on their triggers, also after a gap with the app closed.
5. Founder evidence import and champion graph. → Gate: every move cites a non-LinkedIn source; suppressed rows skipped.
6. Buying-group view and disconfirming field. → Gate: approval blocked at the database until the field is filled or "none found".
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ACCT.snooze | "Snooze" (until a new signal / until a date) | Owner | Account page | Picks an option | "Snoozed until …"; leaves the queue | accounts.snoozed_until or signal rule; audit row | – |
| ACCT.follow | "Follow" (now / in digest) | Owner | Account page | Picks timing | "Following" | Follow row | – |
| EVID.import | "Add your own evidence" (users, waitlist, wins, losses) | Owner | Settings → Your data sources | Imports | Rows listed with source "founder" | Evidence rows; audit row | Bad rows reported |
| GROUP.view | Buying-group section | Owner | Series A+ account | Opens it | Roles found and missing with sources | None | Fewer than 3 roles: says which are missing |
| DISCONF.set | "What argues against" field | Owner | Card before approval | Fills it | Saved | against_claim; audit row | Empty and not "none found": approval blocked (also by the database) |
| ACCT.unsnooze | "Bring back now" | Owner | Snoozed account | Presses it | Back in its tier | Snooze cleared; audit row | – |
| ACCT.unfollow | "Stop following" | Owner | Followed account | Presses it | "Not following" | Follow row removed | – |
| CHAMP.review | "Confirm move" / "Dismiss" | Owner | Detected move listed | Chooses | Move confirmed (account top priority if ICP fit) or closed | champion_moves.status; account row; audit row | No source: move cannot be confirmed |
| DISCONF.none | "None found" with note | Owner | Card before approval | Marks it | Saved | against_none_found; audit row | Fewer than 2 logged counter-searches and no note: refused with the reason |
| SCALE.settings | Source rate-limit settings | Owner | Settings → Research | Changes and saves | Saved | Settings; audit row | Above the published limit: refused |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given 50,000 universe rows Then the universe grows without exceeding the cost cap (discovery stops at 80%, refresh and research at 100%), the watch list is re-checked oldest-first while the app is open, the active queue never exceeds 4 weeks of sends, and Accounts still loads inside the UI-92 budget (F-S2-17).
- Given a 2,000-account watch list Then the cost report shows the refresh cost from the real ledger (F-S2-17).
- Given a rate-limit setting above the published maximum Then it is refused; Given a lower one Then BP-03b's client paces to it (F-S2-17).
- Given a Series A+ account Then the buying-group view shows ≥3 roles when available, each with a source, and names the missing roles (F-S2-05).
- Given a snoozed account When its signal or date has passed, including while the app was closed Then it returns once at the next open with the reason; Given a followed account Then its new signals appear at the chosen timing and no email goes out except through BP-23's digest (F-S2-10, F-S2-15).
- Given imported founder rows Then they appear as evidence with source "founder", bad rows are reported, suppressed addresses are skipped and named, and no sendable person is created (F-S2-14).
- Given a champion move Then it cites a non-LinkedIn source and, once confirmed and the new company fits the ICP, creates a top-priority account that sorts above tier A; two moves to one company make one account (F-S2-19).
- Given a card without `against_claim` or "none found" Then the transition to awaiting_owner and every approval path, bulk included, are refused by the database, and "none found" needs 2 logged counter-searches or a note (F-S2-21).
- Given the erase_person and export paths Then they cover champion_moves and founder_imports rows (BP-23 re-test).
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
- Acceptance tests passed: 9/9 — pasted output.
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
