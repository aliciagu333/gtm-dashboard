# BP-29: Extras: saved views and bulk triage, self-host, notification toggles, retention purge
Serves: R9, R10, R25, R36 | Decisions: D101, D110, D112, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-28 (passing in docs/BUILD_LOG.md)
Recommended effort: medium
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Bulk actions never approve or send, and the bulk action list is a fixed allow-list (skip, later, research again); the action layer refuses any other name (D620).
- The self-host default config has every guardrail on and needs no paid service; the retention purge never touches suppression records.
- v1 has one founder per workspace (D118): every control here is the Owner's. The team extras that used to live here (hand-off, coaching notes, sharing levels, Owner recovery) moved to BP-32.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S8-08, F-S9-01, F-S9-04, F-S9-08; docs/spec/DATA_MODEL.md §8 (12-month purge)
- FOUNDATION_ZERO_COST (static site on Cloudflare Pages, Google sign-in client, BYOK AI key) for the self-host guide
Pre-flight D620–D623 (this prompt's plan fixes). Feature IDs covered: F-S8-08, F-S9-01, F-S9-04 (Should: per-type toggles), F-S9-08. Guardrail IDs enforced: none (completes GC-G4's 12-month purge).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-29`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. The GC-G4 purge test (idle data purged after 12 months, suppression kept) lands here. Every new control, table and job follows the rails in docs/spec/BUG_PREVENTION.md §2 with its §2b browser amendments (contract test, constraints and an upgrade fixture, action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Founders triage fast without ever bulk-sending, and anyone can run their own copy of the product for free with every safety rule on by default.
</objective>

<scope>
In:
- Migration `saved_views` (D620) with constraints and an upgrade fixture (BP-01a). Saved views, filters and bulk triage for research and drafts (skip, later, research again), excluding approve and send (F-S8-08). Bulk calls the same single-item handlers as BP-05b, BP-08 and BP-25, so Account state-machine guards still apply and refused rows are listed with the reason; skip takes one of BP-08's four reasons for the whole selection; research again shows BP-03d's bulk estimate first and is refused over the cap; at most 500 rows, 100 per transaction, one audit row per batch, resumable.
- Self-host (F-S9-01, D622): docs/SELF_HOST.md extends BP-09b's runbook (one deploy document, not two): fork the repo, deploy the static site to the person's own free Cloudflare Pages project (no custom domain needed: the `*.pages.dev` address goes in their own sign-in client's authorised origins), create their own Google sign-in client in Testing mode and add their own address, bring their own AI key; README "Compliance responsibilities"; guardrails on in the default config and no environment variable or config key can turn one off (a planted `DISABLE_*` flag fails the build); a fresh-clone CI job runs the guide's own fenced `selfhost` shell blocks in an empty directory with fakes, builds, serves `out/` and passes the smoke suite; no step needs a card or a secret.
- Notification per-type toggles and "pause real-time, keep digest" (F-S9-04 Should part) as keys on BP-23's `notif_prefs` value, no new table (D621). Safety alerts (opt-out, send failure, bounce spike, sending paused by a safety check) are always real-time and cannot be turned off; the action layer refuses a write that turns one off or turns everything off; the pause moves only non-safety items into the digest and ends by itself.
- 12-month retention purge (F-S9-08, D623): runs at app open (leader tab), after overdue sends are re-evaluated (JOB-44), for unengaged people (no human reply, meeting or open deal in the last 12 months) first collected over 12 months ago; the first-collected clock is never reset; queued steps for them are cancelled first (reason "data retention"), then BP-23's `erase_person()` and `erasure_log` do the removal, in batches of 200 per transaction, resumable and idempotent; person-linked claims and snapshots go with the person, company-level facts stay; suppression, hard-bounce hashes and the pseudonymised audit log are kept; older Drive backup versions holding them are deleted and an older restore replays the erasure log. "Your data" shows when the last purge ran and how many people it removed.
Out (do NOT do): shared workspaces and team extras (BP-32/BP-33); company sign-in and data location (BP-31).
Be ambitious inside the scope: 500 rows selected including rows the state machine refuses, a saved view naming a filter that no longer exists, a self-hoster without a custom domain, a purge due while a send is scheduled for a purged person, a restore from a backup older than a purge, an engaged person first collected 13 months ago (kept), and a laptop that was closed for a month.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-29` row as failing tests (the register has no home rows for this prompt, so the tests named in the acceptance list and in D620–D623 are the guards); commit and tag `bp-29-tests-first`. → Gate: all fail for the right reason.
2. Saved views, filters and bulk triage. → Gate: bulk never approves or sends.
3. Self-host guide and default config. → Gate: a fresh clone in CI builds and passes the smoke suite with docs only and guardrails on.
4. Notification toggles. → Gate: safety alerts can't all be off.
5. Retention purge. → Gate: purge keeps suppression; GC-G4 purge test passes.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| VIEW.save | "Save view" | Owner | Filters set | Names and saves | View listed | Saved view row | – |
| BULK.triage | Bulk research/draft actions (skip, later, research again) | Owner | Rows selected | Picks an action | Applied; summary | Rows updated; audit | Approve and send never offered |
| NOTIF.toggle | Per-type toggles; "Pause real-time, keep digest" | Owner | Settings → Notifications | Changes | Saved | notif_prefs; audit row | Safety alerts cannot be turned off (D621) |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given bulk actions Then approve and send are never offered, and the action layer refuses them if called (F-S8-08).
- Given a saved view When reopened Then the same filters apply (F-S8-08).
- Given a fresh clone in CI Then it builds and passes the smoke suite from the docs only, with every guardrail on in the default config and no paid service needed (F-S9-01, R37).
- Given notification toggles Then defaults match and safety alerts can't all be turned off (F-S9-04).
- Given unengaged people first collected over 12 months ago When the app opens Then the purge removes them while suppression and audit rows remain, a scheduled step for a purged person is cancelled with the reason shown, and a person with a reply, meeting or open deal in the last 12 months is kept without their clock being reset (F-S9-08, GC-G4).
- Given a backup made before a purge When it is restored Then the purged people are removed again by the erasure log replay (F-S9-08, D623).
- Given a selection of 500 rows When bulk skip, later or research again runs Then rows the state machine refuses are untouched and listed, the cost estimate shows before research again, and no approve, send or mark-sent name is accepted by the bulk endpoint (F-S8-08, D620).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-29-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-29 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
- Bug-register rows for BP-29 (home + also) with a passing test: 100% — `bugs_for.py BP-29 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-29-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
