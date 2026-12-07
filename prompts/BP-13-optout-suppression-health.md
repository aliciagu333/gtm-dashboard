# BP-13: Opt-outs, suppression, the manual reply check, bounces and sending health
Serves: R23, R12 | Decisions: D66, D80, D100, D101, D107, D108, D109, D115, D118, D470, D471 | Phase: P6 | Depends on: BP-12b (passing in docs/BUILD_LOG.md)
Recommended effort: high (Tier 1: suppression, opt-outs, send pauses, restore safety)
Status: lean rewrite (D200, D471). Same Tier 1 tests as before; rare cases moved to docs/HARDENING_BACKLOG.md.

<critical>
- An opt-out takes effect at the next reply check (≤60 s while the app is open, and always before any further send), cancels everything queued to that person, and can never be removed.
- Suppression is checked before research, before drafting and at send; a minimal hashed record survives every deletion and every restore from a Drive backup.
- Health thresholds pause sending automatically; only the Owner resumes, after a checklist.
- One founder per workspace (D118): every control is the Owner's; keep other roles' rules in the permissions map for BP-32.
</critical>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13`: it prints the Home and Also rows to test (Tier 1) or check by review (Tier 2); ignore its Standing list, CI runs those. Do not open BUG_PREVENTION.md whole.
</bug_guards>

<objective>
Anyone who says stop — by link, by reply or by bouncing — is never emailed again, and sending pauses itself before a mailbox's reputation is hurt.
</objective>

<tier>
Whole prompt is Tier 1 (compliance, sending, restore). Tests first and tag/hash in the build log, a bug test for every Tier 1 row of `python3 scripts/bugs_for.py BP-13` (Home and Also lists only; ignore Standing), a contract row + e2e (screen and database) for every control below, full reviewer checklist. Do not read DECISIONS.md or BUG_PREVENTION.md whole. Read only GUARDRAILS_CODE.md GC-D1…D7 (GC-D6 re-test), GC-E1, GC-E2, GC-C3, GC-C4 and DATA_MODEL.md §8 (opt-out survives everything), §3d, §3b workspace_dnc, §3c health_events, §5 suppress()/is_suppressed().
</tier>

<must_work>
- `suppress()` and `is_suppressed()` extend BP-05a's `suppression_global` (no second table): email and domain hashes, reason, audit row; cancels queued, scheduled, preflight, to_paste and pasted items; no DELETE or UPDATE for any role; re-labelling can add, never remove (GC-D1, D3, D4). Sources: replies, mailto link, manual path, LinkedIn "They replied", typed in.
- Every suppression is also appended at once to an add-only suppression file in Drive's appDataFolder, merged into the database on every restore and open. Every restore sets `settings_local.restore_hold` (read by `can_send()`, shown as "Checking for replies since your backup — sending resumes when done"); it clears only when the Gmail search since the backup's time has finished (a search, not history ids) and the Drive file is merged (DB-101).
- "Not interested" is handled exactly like unsubscribe, no closing note (GC-D2). Wrong person (GC-C4): steps pause at once; the contact goes on the workspace do-not-contact list (separate from opt-outs) when the ask-for-owner reply goes out or after 48 h, whichever first (reply itself is BP-15).
- 48 h confirmation job (GC-D5): if anything to a suppressed person is still queued, scheduled or held, the workspace's sending blocks and an alert fires.
- Manual path (GC-D7): "Did anyone reply or ask you to stop?" per item blocks all sends to that account until answered; copied text always carries footer and link.
- Suppression screen: person, email, domain; CSV import (preview, accepted/rejected with reasons) and export (cells starting = + - @ neutralized); do-not-contact list beside the opt-out list.
- Bounces (GC-C3): read from Inbox and Spam through the Gmail adapter at each reply check, matched to the send, hard/soft classified (a 200 is not "delivered"); hard bounce marks the address invalid forever, stops that person's steps, suggests another contact.
- Health guard (GC-E1, E2): bounce alert at ≥1%, pause at >2% (rolling 7 days, ≥50 sends); complaints = the app's spam-like-reply signal (no Postmaster data; none is never 0%); with ≥100 sends in 30 days spam-like ≥0.1% pauses the mailbox and ≥0.3% halts every mailbox on that domain (lifted only by the Owner after the checklist); under 100 sends, 2 spam-like replies in 7 days pause; opt-out rate >5% over 100 sends alerts only. Owner-only resume after a checklist, ramp restart.
- Region legal content (footer, notices; EM-67) used by BP-12b's message builder.
- A pasted LinkedIn "They replied" passes the same code keyword net as email (EM-45) before BP-15 triage.
- Migrations (D470) only for what earlier prompts lack, with upgrade fixtures: `sends.bounce_kind` (hard/soft), `sends.bounced_at`, `people.email_status = invalid`, `settings_local.restore_hold`. `health_events` is BP-12a's, `reply_checks` BP-03e's.
</must_work>

<out_of_scope>
Opt-out link and STOP detection (BP-11); restore drills (BP-13b); reply triage and the wrong-person reply (BP-15); exports of everything (BP-23). Edge cases listed in docs/HARDENING_BACKLOG.md (Batch BP-13 to BP-15).
</out_of_scope>

<interaction_contract>
Controls (Owner only; each needs a registry row and an e2e checking screen and database):
| ID | Control | Given → When → Then | Data + audit | Error |
|---|---|---|---|---|
| SUPP.add | "Add to do-not-contact" (person, email or domain) | Suppression screen → add → listed | suppression row, cancellations, audit | Already listed: says so |
| SUPP.import | "Import CSV" → preview → Confirm | imports → counts accepted/rejected with reasons | rows added | Bad rows reported; formulas stored as text |
| SUPP.export | "Export CSV" | downloads | audit row | = + - @ cells neutralized |
| MANUAL.check | per item "No" / "Yes, paste it" | items sent manually today → answers → check closes or reply captured | reply_checks answered; Copy re-enabled; audit | Unanswered: Copy disabled for that account |
| HEALTH.resume | "Resume" after checklist | health pause → checklist done → sending resumes at restarted ramp | health_events, ramp reset, audit | Job or agent: refused |
| BOUNCE.suggest | "Use {other person} instead" | hard bounce → press → new contact on the account, draft needs approval again | audit | None: "No other contact found" |
</interaction_contract>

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
- Given an opt-out made after the newest Drive backup When that backup is restored Then sending stays blocked until a Gmail search since the backup's time has finished and re-applied the opt-out, and manual suppressions are merged from the Drive file (DB-101).
- Given 500 sends in 30 days and 1 spam-like reply (0.2%) Then the mailbox pauses; Given 300 sends and 1 (0.33%) Then every mailbox on that domain halts; Given 1,100 sends and 1 (0.09%) Then nothing pauses (GC-E2).
- Given a restore (any restore) Then `restore_hold` is set and can_send() refuses until the Gmail search and the Drive merge have finished (DB-101).
- Given a pasted LinkedIn reply saying "stop contacting me" Then the person is suppressed at once and their LinkedIn and email steps are cancelled (GC-D1, EM-45).
- Given a wrong-person reply When the ask-for-owner reply is sent, or 48 h pass Then the contact is on the do-not-contact list and no further step to them is scheduled (GC-C4).
</acceptance_tests>

<checks>
Tier 1 parts keep: acceptance tests carry `@spec:` tags and contract rows have state drivers, all in the tests-first commit; `git diff <tests-first-hash> -- tests/acceptance tests/bugs tests/contracts tooling/rail-fixtures` shows no change after it; Tier 1 KPIs: acceptance tests passed N/N and controls without a proven contract test = 0.
Evidence (command and output) in docs/build-log/BP-13.md: `pnpm verify:fast` while building; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-13 --check`; `python3 scripts/validate_context.py`. Rely on CI for 3-browser e2e. Reviewer agent in fresh context.
</checks>

<design_checks>
tokens.css values only; UI_COPY checklist; axe 0 violations; keyboard path; 320 px reflow.
</design_checks>

<on_failure>
Docs/STANDARDS.md §6 loop: up to 3 different approaches, then a fallback that still meets the requirement, recorded as a D# from your block (D140). Never weaken a safety rule or edit a test to fit code; if a test is wrong against the spec, fix it with evidence and a D#. A prompt is never half-passed.
</on_failure>

<when_done>
Log to docs/build-log/BP-13.md (tests-first commit hash; cloud cannot push tags), update docs/build_queue.json and docs/BUILD_LESSONS.md.
</when_done>
