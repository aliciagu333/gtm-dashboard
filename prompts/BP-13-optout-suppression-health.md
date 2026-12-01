# BP-13: Opt-out everywhere, suppression, the manual reply check, bounces and sending health
Serves: R23, R12 | Decisions: D66, D80, D100, D101, D107, D108, D109, D115 | Phase: P6 | Depends on: BP-12b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- An opt-out takes effect in every workspace within 1 minute and can never be removed by any role. The unsubscribe link, page and one-click POST were built in BP-11b; this prompt makes every opt-out cancel everything, everywhere.
- Suppression is checked before research, before drafting and at send; a minimal hashed record survives every deletion and restore.
- Health thresholds pause sending automatically; only the Owner resumes, after a checklist.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/GUARDRAILS_CODE.md section D (GC-D1…D7), section E (GC-E1, E2), GC-C3, GC-C4 (wrong person → workspace do-not-contact list; shared with BP-15), GC-D6 (re-test)
- docs/spec/DATA_MODEL.md §3d (opt_out_events, suppression_global, unsubscribe_tokens), §3b workspace_dnc, §3c health_events, §5 (suppress(), is_suppressed()), §8 (opt-out survives everything)
- docs/design/FEATURES.md rows F-S4-05, F-S4-06, F-S4-11, F-S4-16
Feature IDs covered: F-S4-05, F-S4-06, F-S4-11, F-S4-16. Guardrail IDs enforced: GC-D1, GC-D2, GC-D3, GC-D4, GC-D5, GC-D7, GC-E1, GC-E2, GC-C3, GC-C4.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-37, EM-44 (global and instant), EM-45 (opt-out replies caught by the code keyword net even if triage fails), EM-46, EM-47, EM-48, EM-02 (bounces read from the inbox through the adapter, hard and soft classified, matched to their send; a 200 is not "delivered"), EM-49, EM-50, EM-56 (rates on tiny denominators; no Postmaster data never read as 0%), SEC-15 (rate limits on public endpoints), EM-67 (CASL and region legal content). Re-test: EM-40…EM-43 and SEC-14 (unsubscribe, built in BP-11b), DB-101 (suppressions survive restore; the restore flow is BP-13b).
</bug_guards>

<objective>
Anyone who says stop — by link, by reply or by bouncing — is never emailed again by any workspace, and sending pauses itself before a mailbox's reputation is hurt.
</objective>

<scope>
In:
- Extend BP-11b's `suppress()` and BP-05a's `is_suppressed()` (GC-D1, GC-D3, GC-D4): global email and domain hashes, reasons, cancellation of queued, scheduled, preflight and to_paste items in every workspace, audit rows; no DELETE or UPDATE for any role; re-labelling can add, never remove.
- "Not interested" handled exactly like unsubscribe, with no closing note (GC-D2); wrong person (GC-C4): steps pause at once; the contact goes on the workspace do-not-contact list (not the global list) when the ask-for-owner reply goes out or after 48 h, whichever is first; shared with BP-15.
- 48 h confirmation job (GC-D5): verifies nothing to that person remains anywhere; if anything does, the workspace's sending blocks and an alert fires.
- Manual path daily check (GC-D7): "Did anyone reply or ask you to stop?" per item, blocking all sends to that account until answered; copied text always carries the footer and link.
- Suppression list screen (F-S4-06): person, email, domain; import (CSV) and export (safe CSV); workspace do-not-contact list alongside the global list.
- Bounces (F-S4-16, GC-C3): DSNs read from the connected inbox through the adapter, matched to the send; hard bounce marks the address invalid forever, stops that person's steps and suggests another contact.
- Health guard (F-S4-11, GC-E1, GC-E2): bounce alert at ≥1%, pause at >2% (rolling 7 days, ≥50 sends); complaints from Postmaster where available, otherwise the app's spam-like-reply signal; opt-out-rate alert only; Owner-only resume after a checklist; ramp restart.
- Region legal content per EM-67 (footer and notices by region), used by the BP-12b message builder.
Out (do NOT do): unsubscribe tokens, page and endpoint (BP-11b); off-database suppression log and restore flow (BP-13b); reply triage and the wrong-person reply itself (BP-15); exports of everything (BP-23).
Be ambitious inside the scope: an opt-out arriving between reservation and hand-off, a bounce for a message sent from another workspace, and a wrong-person reply on a shared domain.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-13` row as failing tests; commit and tag `bp-13-tests-first`. → Gate: all fail for the right reason.
2. `suppress()`, global hashes, cancellation everywhere, no-delete rules. → Gate: GC-D1, D3, D4 pass within 1 minute.
3. Not-interested, wrong-person do-not-contact rule, 48 h confirmation job. → Gate: GC-D2 and GC-D5 pass.
4. Manual daily reply check. → Gate: GC-D7 passes.
5. Suppression screen with safe import and export. → Gate: formula cells neutralized.
6. Bounce reading, classification and the invalid-forever rule. → Gate: GC-C3 and F-S4-16 pass.
7. Health guard with the right denominators and Owner-only resume. → Gate: GC-E1 and GC-E2 pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SUPP.add | "Add to do-not-contact" (person, email or domain) | Owner, Admin; Member insert only | Suppression screen | Adds an entry | Listed | suppression row; cancellations; audit row | Already listed: says so |
| SUPP.import | "Import CSV" → preview → Confirm | Owner, Admin | Suppression screen | Imports | Counts accepted and rejected with reasons | Rows added | Bad rows reported; formulas stored as text |
| SUPP.export | "Export CSV" | Owner, Admin | Suppression screen | Exports | File downloads | Audit row | Cells starting with = + - @ neutralized |
| MANUAL.check | "Did anyone reply or ask you to stop?" per item: "No" / "Yes, paste it" | Owner (manual path) | Items sent manually today | Answers | Check closes or the reply is captured | reply_checks answered; Copy re-enabled; audit row | Unanswered: Copy disabled for that account |
| HEALTH.resume | "Resume" after an auto-pause, with checklist | Owner | Health pause | Completes the checklist, presses Resume | Sending resumes at the restarted ramp | health_events; ramp reset; audit row | Admin: 403 with "Only {Owner} can resume" |
| BOUNCE.suggest | "Use {other person} instead" | Owner, Admin | Hard bounce on a contact | Presses it | New contact added to the account | Draft needs approval again for the new person | None available: "No other contact found" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a step queued in workspace 2 When the person unsubscribes from workspace 1's email Then they are suppressed everywhere and the step is cancelled within 1 minute (GC-D1).
- Given a "not interested" reply Then the person is suppressed and no draft is offered (GC-D2).
- Given a suppressed email When a draft is inserted, research is requested or a send is due Then each is refused (GC-D3, F-S4-06).
- Given an Owner deleting a suppression row, or re-labelling an unsubscribe reply as interested Then the deletion is denied and the suppression stays (GC-D4).
- Given a leftover held item to a suppressed person When the 48 h check runs Then the workspace's sending blocks and an alert fires (GC-D5, F-S4-05).
- Given 3 manual sends with today's check unanswered Then Copy is disabled and the check shows first (GC-D7).
- Given 51 sends and 2 bounces in 7 days Then the mailbox pauses; at ≥1% an alert fires first (GC-E1, F-S4-11).
- Given Postmaster at 0.3% Then the whole domain stops; Given no Postmaster data, 40 sends and 2 spam-like replies in 7 days Then the mailbox pauses; Given 1 opt-out in 30 sends Then nothing pauses (GC-E2).
- Given an Admin pressing Resume after a health pause Then 403 (F-S4-11).
- Given a hard bounce Then the address is invalid forever, the person's steps stop and another contact is suggested (GC-C3, F-S4-16).
- Given a one-click POST from workspace 1's email When workspace 2 has a scheduled step to that person Then the step is cancelled within 1 minute (GC-D6 re-test, GC-D1).
- Given a wrong-person reply When the ask-for-owner reply is sent, or 48 h pass Then the contact is on the workspace do-not-contact list, not the global list, and other workspaces can still contact them (GC-C4).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-13-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-13 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 12/12 — pasted output.
- Bug-register rows for BP-13 (home + also) with a passing test: 100% — `bugs_for.py BP-13 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-13-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
