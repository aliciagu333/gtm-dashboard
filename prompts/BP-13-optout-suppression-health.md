# BP-13: Opt-outs, suppression, the manual reply check, bounces and sending health
Serves: R23, R12 | Decisions: D66, D80, D100, D101, D107, D108, D109, D115, D118 | Phase: P6 | Depends on: BP-12b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- An opt-out takes effect at the next reply check (≤60 s while the app is open, and always before any further send), cancels everything queued to that person, and can never be removed. The mailto link and STOP detection were built in BP-11; this prompt makes every opt-out cancel everything.
- Suppression is checked before research, before drafting and at send; a minimal hashed record survives every deletion and every restore from a Drive backup.
- Health thresholds pause sending automatically; only the Owner resumes, after a checklist.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/GUARDRAILS_CODE.md section D (GC-D1…D7), section E (GC-E1, E2), GC-C3, GC-C4 (wrong person → workspace do-not-contact list; shared with BP-15), GC-D6 (re-test)
- docs/spec/DATA_MODEL.md §0 (suppression per founder; restore re-applies newer opt-outs), §3d (opt_out_events, suppression_global), §3b workspace_dnc, §3c health_events, §5 (suppress(), is_suppressed()), §8 (opt-out survives everything)
- docs/design/FEATURES.md rows F-S4-05, F-S4-06, F-S4-11, F-S4-16
Feature IDs covered: F-S4-05, F-S4-06, F-S4-11, F-S4-16. Guardrail IDs enforced: GC-D1, GC-D2, GC-D3, GC-D4, GC-D5, GC-D7, GC-E1, GC-E2, GC-C3 (GC-C4 re-tested; home BP-15).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-37 and EM-44 (immediate within the founder's workspace; per founder by design), EM-45 (opt-out replies caught by the code keyword net even if triage fails), EM-46, EM-47, EM-48, EM-02 (bounces read from the inbox through the Gmail adapter, hard and soft classified, matched to their send; a 200 is not "delivered"), EM-49, EM-50, EM-56 (rates on tiny denominators; no complaint data never read as 0%), EM-67 (CASL and region legal content). Re-test: EM-43 and EM-71 (opt-out link and STOP detection, BP-11), DB-101 (suppressions survive restore; the restore flow is BP-13b).
</bug_guards>

<objective>
Anyone who says stop — by link, by reply or by bouncing — is never emailed again, and sending pauses itself before a mailbox's reputation is hurt.
</objective>

<scope>
In:
- Suppression survives restores: every suppression (from replies, the mailto link, the manual path, LinkedIn "They replied" or typed in) is also appended at once to a small add-only suppression file in Drive's appDataFolder, merged into the database on every restore and every open; after any restore, sending is blocked until a Gmail search for replies since the backup's time has finished.
- Extend BP-11's `suppress()` and BP-05a's `is_suppressed()` over the `suppression_global` table BP-05a created (D169; no second suppression table) (GC-D1, GC-D3, GC-D4): email and domain hashes, reasons, cancellation of queued, scheduled, preflight, to_paste and pasted items, audit rows; no DELETE or UPDATE for any role; re-labelling can add, never remove.
- "Not interested" handled exactly like unsubscribe, with no closing note (GC-D2); wrong person (GC-C4): steps pause at once; the contact goes on the do-not-contact list (separate from the opt-out list) when the ask-for-owner reply goes out or after 48 h, whichever is first; shared with BP-15.
- 48 h confirmation job (GC-D5): verifies nothing to that person remains queued, scheduled or held; if anything does, the workspace's sending blocks and an alert fires.
- Manual path daily check (GC-D7): "Did anyone reply or ask you to stop?" per item, blocking all sends to that account until answered; copied text always carries the footer and link.
- Suppression list screen (F-S4-06): person, email, domain; import (CSV) and export (safe CSV); the do-not-contact list alongside the opt-out list.
- Bounces (F-S4-16, GC-C3): bounce messages read from Inbox and Spam through the Gmail adapter at each reply check, matched to the send; hard bounce marks the address invalid forever, stops that person's steps and suggests another contact.
- Health guard (F-S4-11, GC-E1, GC-E2): bounce alert at ≥1%, pause at >2% (rolling 7 days, ≥50 sends); complaints from the app's spam-like-reply signal (no Postmaster data in the browser); opt-out-rate alert only; Owner-only resume after a checklist; ramp restart.
- Region legal content per EM-67 (footer and notices by region), used by the BP-12b message builder.
- Migrations (D470), only what earlier prompts did not create, with upgrade fixtures: the bounce columns (`sends.bounce_kind` hard/soft, `sends.bounced_at`; `people.email_status` value `invalid`) and `settings_local.restore_hold` (set by BP-01b's restore path on every restore, auto or chosen; cleared only when the Gmail search since the backup's time has finished and the Drive suppression file is merged; read by `can_send()` and shown as "Checking for replies since your backup — sending resumes when done"). `health_events` is BP-12a's table, `reply_checks` is BP-03e's.
- Complaint thresholds (GC-E2, D470): with ≥100 sends in 30 days, spam-like replies ≥0.1% pause the mailbox and ≥0.3% halt every mailbox on that sending domain (halt is lifted only by the Owner after the checklist); below 100 sends, 2 spam-like replies in 7 days pause the mailbox; the opt-out-rate alert (>5% over 100 sends) never pauses. Each of these has its own test, including the denominators.
- Pasted LinkedIn replies (D470): a "They replied" paste (BP-14) goes through the same code keyword net as email (EM-45) before BP-15 triage, so a pasted STOP suppresses the person at once.
Out (do NOT do): the opt-out link and STOP detection (BP-11); restore drills (BP-13b); reply triage and the wrong-person reply itself (BP-15); exports of everything (BP-23).
Be ambitious inside the scope: an opt-out arriving between reservation and hand-off, a bounce for a message sent from another device, an opt-out made after the latest backup followed by a restore, and a wrong-person reply on a shared domain.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-13` row as failing tests; commit and tag `bp-13-tests-first`. → Gate: all fail for the right reason.
2. `suppress()`, hashes, cancellation of everything queued, no-delete triggers, re-apply after restore. → Gate: GC-D1, D3, D4 pass at the next check.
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
| SUPP.add | "Add to do-not-contact" (person, email or domain) | Owner | Suppression screen | Adds an entry | Listed | suppression row; cancellations; audit row | Already listed: says so |
| SUPP.import | "Import CSV" → preview → Confirm | Owner | Suppression screen | Imports | Counts accepted and rejected with reasons | Rows added | Bad rows reported; formulas stored as text |
| SUPP.export | "Export CSV" | Owner | Suppression screen | Exports | File downloads | Audit row | Cells starting with = + - @ neutralized |
| MANUAL.check | "Did anyone reply or ask you to stop?" per item: "No" / "Yes, paste it" | Owner | Items sent manually today | Answers | Check closes or the reply is captured | reply_checks answered; Copy re-enabled; audit row | Unanswered: Copy disabled for that account |
| HEALTH.resume | "Resume" after an auto-pause, with checklist | Owner | Health pause | Completes the checklist, presses Resume | Sending resumes at the restarted ramp | health_events; ramp reset; audit row | Job or agent: refused |
| BOUNCE.suggest | "Use {other person} instead" | Owner | Hard bounce on a contact | Presses it | New contact added to the account | Draft needs approval again for the new person | None available: "No other contact found" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given 3 steps queued to a person When they reply STOP Then they are suppressed and all 3 steps are cancelled at the next reply check (≤60 s while open) and before any send (GC-D1, F-S4-05).
- Given a "not interested" reply Then the person is suppressed and no draft is offered (GC-D2).
- Given a suppressed email When a draft is inserted, research is requested or a send is due Then each is refused (GC-D3, F-S4-06).
- Given an Owner deleting a suppression row, or re-labelling an unsubscribe reply as interested Then the deletion is denied and the suppression stays (GC-D4).
- Given a leftover held item to a suppressed person When the 48 h check runs Then the workspace's sending blocks and an alert fires (GC-D5, F-S4-05).
- Given 3 manual sends with today's check unanswered Then Copy is disabled and the check shows first (GC-D7).
- Given 51 sends and 2 bounces in 7 days Then the mailbox pauses; at ≥1% an alert fires first (GC-E1, F-S4-11).
- Given 40 sends and 2 spam-like replies in 7 days Then the mailbox pauses; Given 1 opt-out in 30 sends Then nothing pauses (GC-E2).
- Given a health pause When a job or agent tries to resume it Then it is refused; only the Owner's click after the checklist resumes (F-S4-11).
- Given a hard bounce Then the address is invalid forever, the person's steps stop and another contact is suggested (GC-C3, F-S4-16).
- Given an opt-out made after the newest Drive backup When that backup is restored Then sending stays blocked until a Gmail search for replies since the backup's time (a search, not history ids, which may have expired) has finished and re-applied the opt-out, and manual suppressions are merged from the Drive suppression file (DB-101 re-test).
- Given 500 sends in 30 days and 1 spam-like reply (0.2%) Then the mailbox pauses; Given 300 sends and 1 spam-like reply (0.33%) Then every mailbox on that domain halts; Given 1,100 sends and 1 spam-like reply (0.09%) Then nothing pauses (GC-E2).
- Given a restore (any restore) Then `restore_hold` is set and can_send() refuses until the Gmail search and the Drive suppression merge have finished (DB-101).
- Given a pasted LinkedIn reply saying "stop contacting me" Then the person is suppressed at once and their LinkedIn and email steps are cancelled (GC-D1, EM-45).
- Given a wrong-person reply When the ask-for-owner reply is sent, or 48 h pass Then the contact is on the do-not-contact list and no further step to them is scheduled (GC-C4).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-13-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-13 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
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
