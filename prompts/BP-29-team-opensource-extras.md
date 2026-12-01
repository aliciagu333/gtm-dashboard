# BP-29: Team and open-source extras: hand-off, saved views, coaching notes, sharing levels, Owner recovery, self-host, notification toggles, retention purge
Serves: R9, R10, R25, R36 | Decisions: D81, D101, D110, D112 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-28 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Bulk actions never approve or send; Owner recovery is a logged support process, never self-service.
- The self-host default config has every guardrail on; the retention purge never touches suppression records.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/FEATURES.md rows F-S8-07b, F-S8-08, F-S8-12, F-S8-14, F-S8-15b, F-S9-01, F-S9-04, F-S9-08; docs/spec/DATA_MODEL.md §8 (12-month purge)
- docs/design/PERMISSIONS.md (hand-off and recovery rows); research/AG-12-technical-backbone/TECH_DESIGN.md (self-host)
Feature IDs covered: F-S8-07b, F-S8-08, F-S8-12, F-S8-14, F-S8-15b, F-S9-01, F-S9-04 (Should: per-type toggles), F-S9-08. Guardrail IDs enforced: none (completes GC-G4's 12-month purge).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-29`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. The GC-G4 purge test (idle data purged after 12 months, suppression kept) lands here. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, row security and isolation test, action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Growing teams hand work off cleanly and share safely, and anyone can run the product themselves with every safety rule on by default.
</objective>

<scope>
In:
- Ownership hand-off on reassignment, moving tasks and history; replies routed to the account owner (F-S8-07b).
- Saved views, filters and bulk triage for research and drafts, excluding approve and send (F-S8-08).
- Coaching notes in kits for the first sales hire, shown only to that hire and the Owner (F-S8-12).
- Per-person email sharing level: Private / Subject only / Shared (F-S8-14).
- Owner recovery (F-S8-15b): a logged support process to restore or hand off a lost Owner seat, with identity checks and an audit entry.
- Self-host (F-S9-01): docs, bring-your-own model keys, founder's own Google project, README "Compliance responsibilities", guardrails on in the default config; a fresh clone runs from the docs alone.
- Notification per-type toggles and "pause real-time, keep digest" (F-S9-04 Should part), with no single "all off" for safety alerts.
- 12-month retention purge (F-S9-08): first-collected clock never reset; suppression and audit kept.
Out (do NOT do): SSO and residency (BP-31).
Be ambitious inside the scope: reassigning 500 accounts, a lost Owner in an agency workspace, a self-hoster with no Langfuse, and a purge run during a send.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-29` row; commit and tag `bp-29-tests-first`. → Gate: all fail for the right reason.
2. Hand-off, saved views, bulk triage, sharing levels, coaching notes. → Gate: bulk never approves or sends.
3. Owner recovery process. → Gate: audit entry on every recovery.
4. Self-host docs and default config. → Gate: a fresh clone in CI runs with docs only and guardrails on.
5. Notification toggles and retention purge. → Gate: purge keeps suppression; GC-G4 purge test passes.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ACCT.reassign | "Reassign" (single or bulk) | Owner, Admin | Accounts selected | Picks a new owner | Ownership, tasks and history moved | accounts.owner_user_id; audit rows | – |
| VIEW.save | "Save view" | All but Viewer | Filters set | Names and saves | View listed | Saved view row | – |
| BULK.triage | Bulk research/draft actions (skip, later, research) | Owner, Admin, Member (own) | Rows selected | Picks an action | Applied; summary | Rows updated; audit | Approve and send never offered |
| SHARE.level | Email sharing level | Each person for their own mail | Settings → Sharing | Picks Private / Subject only / Shared | Saved | Preference; audit row | – |
| COACH.note | Coaching note in a kit | Owner (write); first sales hire (read) | Kit open | Writes a note | Note shown to the hire | Note row | Others: not shown |
| NOTIF.toggle | Per-type toggles; "Pause real-time, keep digest" | Each user | Settings → Notifications | Changes | Saved | notif_prefs | Safety alerts: cannot all be off |
| RECOVERY.request | "I've lost access to the Owner account" (support form) | Signed-out founder or Admin | Owner seat inaccessible | Submits | "Support will verify you" | Recovery case logged | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a reassignment Then tasks and history move and replies route to the new owner (F-S8-07b).
- Given bulk actions Then approve and send are never offered (F-S8-08).
- Given coaching notes Then only the first sales hire and the Owner see them (F-S8-12).
- Given each sharing level Then teammates see only that level (F-S8-14).
- Given an Owner recovery Then it leaves an audit entry and follows the identity checks (F-S8-15b).
- Given a fresh clone in CI Then it runs from the docs only with every guardrail on in the default config (F-S9-01).
- Given notification toggles Then defaults match and safety alerts can't all be turned off (F-S9-04).
- Given records older than 12 months Then the purge removes them while suppression and audit rows remain (F-S9-08, GC-G4).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-29-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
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
