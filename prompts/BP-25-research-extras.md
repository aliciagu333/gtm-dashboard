# BP-25: Research extras: buying-group view, snooze and follow, founder evidence, universe at scale, champion moves, disconfirming evidence
Serves: R2, R4, R35, R36 | Decisions: D87, D101, D110, D112, D118, D580–D584, lean mode (D585) | Phase: P6b | Depends on: BP-24 (passing)
Recommended effort: medium. Mostly Tier 2; Tier 1 pieces: cost cap, `is_suppressed()` on imports, the database approval guard, export/erase coverage.
Status: approved; rewritten lean 2026-12-07 (D585). Rare cases in docs/HARDENING_BACKLOG.md (section BP-25).

Feature IDs covered: F-S2-05 (Should: buying-group view), F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21.

<objective>
The research engine keeps a large, fresh pool of well-evidenced accounts so the founder's queue is full of the right companies at the right moment, without extra cost or risk.

</objective>

## Tier 1 rules this touches (verbatim)
- Research at scale stays inside the daily cost cap (universe discovery stops at 80%, refresh and research at 100%, partial results kept) and the free-source rate limits; the active queue never exceeds 4 weeks of sends.
- Imported users, waitlist rows and champions are personal data: they join export and `erase_person` (BP-23), pass `is_suppressed()` before anything is created from them, and never become a sendable contact except through BP-06's contact finder, the region gate and Owner approval (D580).
- Champion moves and buying groups come only from the founder's own data and public non-LinkedIn sources; untrusted text only via the quarantined extractor.
- No awaiting_owner transition and no `approve_sequence()` (bulk included) without `against_claim` or `against_none_found`: a database rule (D583).
- v1 has one founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map so BP-32 only switches them on.

## Must work
1. Migrations (D580), each with constraints and an upgrade fixture: `account_follows`; `champion_moves` (person_name, from/to domain, source_id, detected_by, status new/confirmed/dismissed); `source_limits` (host, per_minute, per_day); `founder_imports` (kind users/waitlist/wins/losses, file hash, counts); `accounts.snooze_signal`, `accounts.top_priority_reason` (null/champion_move/referral) + `top_priority_at`; `account_hypotheses.against_none_found` + `against_none_note`. DATA_MODEL §3b matches.
2. Universe builder and watch-list refresher (agents 1 and 2) run only in the leader tab while the app is open (JOB-44): oldest-checked-first, bounded catch-up at next open. Universe rows are light and stay out of the Accounts render (count plus 50-per-page search), so BP-05b's 2,000-account budget (UI-92) holds. A cost report for refreshing 2,000 watch-list accounts, from BP-03d's real usage ledger, shows before the watch list goes above 500.
3. Source rate limits as settings: Companies House 600 per 5 minutes and EDGAR 10 per second are the maximums; a higher value is refused; a lower one is honoured by BP-03b's `perHostLimit`. EDGAR through web fetch cannot set our User-Agent, so pace at or below its ceiling and log the first live check (D581).
4. Snooze (until a new signal or a date) and Follow (now or in the digest). Snooze is offered only before approval and blocks approval while it lasts; `canSend` and the sequence state machine are untouched (D582). "New signal" = a dated source with `sources.signal` published after the snooze, checked at open and after each refresh; an expired or fired snooze returns the account once with the reason. Follow adds an in-app and browser notification while the app is open, or joins BP-23's digest; never an extra email.
5. Founder evidence import (users, waitlist, wins, losses): `sources.provenance = founder_input`, bad rows reported by row number, formula-prefixed cells neutralised (SEC-31 in reverse), cap 50,000 rows parsed off the main thread, suppressed addresses skipped and named, no sendable person created.
6. Champion graph from own data only: the imported customer list (person now at a new domain), a bounce on a known champion followed by a new-domain sign-up, team pages or press via the quarantined extractor. Each move cites its source; the founder confirms or dismisses; a confirmed move into an ICP-fit account sets `top_priority_reason = champion_move` (sorts above tier A). Two champions to one company make one account with two move rows. No source: cannot be confirmed.
7. Buying-group view for Series A+ and enterprise sellers: roles found and missing, at least 3 when available, each with a source, built on BP-06's finder (no second finder).
8. Disconfirming evidence: agent 3 returns `disconfirming[]` or "none found" after at least 2 logged counter-searches, or the founder writes `against_none_note`. Accounts already approved are untouched; those already awaiting_owner show "One more answer needed" and are held from bulk approve.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-25` (prints only this prompt's rows). Tier 1 rows each become a test, committed before the code; Tier 2 rows are a reviewer checklist, not tests (D197).
</bug_guards>

<acceptance_tests>
Tier 1 (tests first, hash in docs/build-log/BP-25.md):
- At 50,000 universe rows discovery stops at 80% and refresh at 100% of the cap, and the queue never exceeds 4 weeks of sends.
- A card without `against_claim` or "none found" is refused by the database at awaiting_owner and on every approval path, bulk included; "none found" needs 2 logged counter-searches or a note (F-S2-21).
- Imported rows and champions are suppression-checked, create no sendable person, and are covered by export and `erase_person` (BP-23 re-test).
- A rate-limit setting above the published maximum is refused.

Tier 2 (with the code; no tag, no per-control e2e):
- Accounts loads inside the UI-92 budget with 50,000 universe rows; the cost report uses the real ledger; the client paces to a lower limit.
- A snoozed account whose signal or date passed, even while the app was closed, returns once with its reason; a followed account's signals appear at the chosen timing.
- Import shows founder-source evidence, reports bad rows, skips and names suppressed addresses.
- A confirmed ICP-fit champion move creates a top-priority account above tier A, citing a non-LinkedIn source.
- The buying-group view shows at least 3 roles with sources and names the missing ones.
Extend the founder-journey e2e with snooze and the disconfirming step.
</acceptance_tests>

## Registry note
New control prefixes (ACCT snooze/follow, EVID, GROUP, CHAMP, SCALE) fail closed to Tier 1. Register the Tier 2 ones in `tier2Patterns` with a D# from D585–D589; DISCONF.* and SCALE.settings stay Tier 1 (approval guard, cost) with a registry row and @ctl e2e. BP-25 must widen BP-09's approval.ts test seeds with `against_none_found` or BP-09 tests break under D583.

## Out of scope
Paid enrichment (BP-30); any LinkedIn-derived source; a CRM connector (CSV import is the v1 path, R37); background work while the app is closed; extreme cases in HARDENING_BACKLOG (registry outage, 50,000-row CSV with formula cells at scale, and similar).

<checks>
`python3 scripts/bugs_for.py BP-25` prints only this prompt's rows; re-test BP-05a entity-resolution and BP-03b fetch rows at scale (Tier 1 need tests, Tier 2 are a review checklist). `pnpm verify:fast` while building, `pnpm verify:full` once before the PR, CI runs the 3-browser e2e. Record log, D# and issues in docs/build-log/BP-25.md. Resolve failures yourself (docs/STANDARDS.md §6) and record a D#.
</checks>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 approaches, then a fallback that still meets the requirement) and record a D# from your block. Never weaken a safety rule (GUARDRAILS_CODE) or remove a check. If a test or rail is wrong against the specs, fix it with evidence and record why (D140).
</on_failure>
