# BP-29: Extras: saved views and bulk triage, self-host, notification toggles, retention purge
Serves: R9, R10, R25, R36 | Decisions: D101, D110, D112, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-28 (passing in docs/BUILD_LOG.md)
Recommended effort: medium
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Bulk actions never approve or send.
- The self-host default config has every guardrail on and needs no paid service; the retention purge never touches suppression records.
- v1 has one founder per workspace (D118): every control here is the Owner's. The team extras that used to live here (hand-off, coaching notes, sharing levels, Owner recovery) moved to BP-32.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S8-08, F-S9-01, F-S9-04, F-S9-08; docs/spec/DATA_MODEL.md §8 (12-month purge)
- FOUNDATION_ZERO_COST (static site on Cloudflare Pages, Google sign-in client, BYOK AI key) for the self-host guide
Feature IDs covered: F-S8-08, F-S9-01, F-S9-04 (Should: per-type toggles), F-S9-08. Guardrail IDs enforced: none (completes GC-G4's 12-month purge).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-29`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. The GC-G4 purge test (idle data purged after 12 months, suppression kept) lands here. Every new control, table and job follows the rails in docs/spec/BUG_PREVENTION.md §2 with its §2b browser amendments (contract test, constraints and an upgrade fixture, action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Founders triage fast without ever bulk-sending, and anyone can run their own copy of the product for free with every safety rule on by default.
</objective>

<scope>
In:
- Saved views, filters and bulk triage for research and drafts (skip, later, research again), excluding approve and send (F-S8-08).
- Self-host (F-S9-01): a guide to fork the repo, deploy the static site to the person's own free Cloudflare Pages project, create their own Google sign-in client, and bring their own AI key; README "Compliance responsibilities"; guardrails on in the default config; a fresh clone builds and passes the smoke suite from the docs alone; no step needs a card.
- Notification per-type toggles and "pause real-time, keep digest" (F-S9-04 Should part), with no single "all off" for safety alerts.
- 12-month retention purge (F-S9-08): runs at app open (leader tab) for records first collected over 12 months ago; the first-collected clock is never reset; suppression and audit kept; the next backup replaces older versions.
Out (do NOT do): shared workspaces and team extras (BP-32/BP-33); company sign-in and data location (BP-31).
Be ambitious inside the scope: 500 rows selected, a self-hoster without a custom domain, a purge due while a send is scheduled for a purged person, and a laptop that was closed for a month.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-29` row as failing tests; commit and tag `bp-29-tests-first`. → Gate: all fail for the right reason.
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
| NOTIF.toggle | Per-type toggles; "Pause real-time, keep digest" | Owner | Settings → Notifications | Changes | Saved | notif_prefs; audit row | Safety alerts: cannot all be off |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given bulk actions Then approve and send are never offered, and the action layer refuses them if called (F-S8-08).
- Given a saved view When reopened Then the same filters apply (F-S8-08).
- Given a fresh clone in CI Then it builds and passes the smoke suite from the docs only, with every guardrail on in the default config and no paid service needed (F-S9-01, R37).
- Given notification toggles Then defaults match and safety alerts can't all be turned off (F-S9-04).
- Given records first collected over 12 months ago When the app opens Then the purge removes them while suppression and audit rows remain, and a scheduled step for a purged person is cancelled (F-S9-08, GC-G4).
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
- Acceptance tests passed: 6/6 — pasted output.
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
