# BP-23: Notifications digest and data rights (export and delete)
Serves: R23, R25, R29 | Decisions: D99, D100, D101, D115 | Phase: P6 | Depends on: BP-22 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M71), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Deleting a workspace or a person removes everything except the minimal suppression record, which survives every deletion, backup and restore.
- Exports contain only the requester's workspace, are safe to open in Google Sheets, and need a fresh sign-in check.
- Notifications carry no message bodies; real-time alerts are limited to the listed types, and there is no single "all off" switch for the safety alerts.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/FEATURES.md rows F-S9-04, F-S9-05; docs/spec/DATA_MODEL.md §3e (notifications_outbox, dsr_requests), §8 Retention and erasure, §7 Audit log (pseudonymize after erasure)
- docs/design/SCREENS_SPEC.md §6 (weekly email), §1 (alerts); docs/DECISIONS.md D101 (audit rows pseudonymized after erasure)
- the data-use notice and "Your data" page from BP-04a (buttons arrive here)
Feature IDs covered: F-S9-04 (Must), F-S9-05. Guardrail IDs enforced: none (re-tests GC-D4).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-23`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-97 (erasure pseudonymizes audit rows without breaking the hash chain), DB-98 (a restore never resurrects erased people: erasure log replayed after restore), DB-95, SEC-31, UI-67 (every exported cell neutralized, including full-width and control characters), DB-100 (exports scoped by RLS, never run as service role), SEC-45 (export and delete need a fresh sign-in check and the Owner), DB-22 (export files in private, workspace-scoped storage with short-lived links), DB-66 (digest times in the user's zone), AI-37 (model text in emails and exports rendered safely), SEC-35 (security events alerted), UI-18 re-test (large exports streamed, not through action bodies).
</bug_guards>

<objective>
Founders get exactly the alerts that matter and one calm digest, and anyone — founder or prospect — can have their data exported or erased completely, except the record that keeps them from being emailed again.
</objective>

<scope>
In:
- Migrations: dsr_requests, notif_prefs (DATA_MODEL §3e) with RLS and isolation tests.
- Notifications (F-S9-04 Must part), built on BP-09's notifications_outbox and transactional sender (add notif_prefs): daily digest at the user's chosen time and zone; real-time only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out, send failure or bounce spike; no bodies in notifications; delivered through notifications_outbox (in-app and product email); the BP-15 and BP-17 alerts move onto this channel.
- Data rights (F-S9-05): full workspace export (safe CSVs and JSON, streamed, private storage, short-lived link); workspace deletion (everything except suppression hashes and counters); per-person export and erasure within 30 days through dsr_requests (logged by the Owner or Admin), erase_person() per DATA_MODEL §8 including Langfuse traces via agent_runs.person_ids and pseudonymized audit rows; an erasure log replayed after any restore.
- "Your data" page buttons (replacing BP-04a's explainer-only page).
Out (do NOT do): per-type notification toggles and "pause real-time" (BP-29); 12-month retention purge (BP-29).
Be ambitious inside the scope: a 2 GB export, an erasure while a send is scheduled, an erasure request for someone who also unsubscribed, and a restore after an erasure.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-23` row as failing tests; commit and tag `bp-23-tests-first`. → Gate: all fail for the right reason.
2. Digest scheduling on the BP-09 notifications_outbox by zone, real-time types. → Gate: defaults match; no bodies.
3. Workspace export with safe CSVs and private storage. → Gate: export opens cleanly in Google Sheets.
4. Workspace deletion. → Gate: only suppression rows and counters remain.
5. Per-person export and erasure, trace deletion, audit pseudonymization, post-restore replay. → Gate: DB-97 and DB-98 pass.
6. "Your data" page. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| NOTIF.digest.time | Digest time picker (time + zone) | Each user | Settings → Notifications | Picks a time | Saved; next digest time shown | notif_prefs; audit row | – |
| DATA.export | "Export all data" | Owner | Your data page | Confirms with a fresh sign-in code | "We'll email you a link when it's ready" | Export job; private file; audit row | Admin: hidden; signed in long ago: asks for a code first |
| DATA.delete_ws | "Delete this workspace" | Owner | Your data page | Types the workspace name and confirms with a code | Signed out of that workspace; confirmation email | Deletion per §8; suppression kept; audit (kept) | Admin: hidden; agency client: Owner only |
| DSR.log | "Log a request" (person, export or delete) | Owner, Admin | Your data page | Logs it | Request listed with due date (+30 days) | dsr_requests row; audit row | Person not found: searches by email hash |
| DSR.complete | "Run erasure" / "Send export" on a request | Owner | Request listed | Confirms | Status Done with date | erase_person() or export; audit row | Person also opted out: suppression kept and stated |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given default settings Then real-time alerts fire only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out and send failure or bounce spike; the digest arrives at the chosen local time; there is no single "all off" (F-S9-04).
- Given any notification Then it contains no draft or reply body (F-S9-04).
- Given a workspace deletion Then only suppression records and counters remain (F-S9-05).
- Given a per-person erasure request Then it completes within 30 days, deletes the person, claims, bodies, replies, kit mentions and traces, and pseudonymizes audit rows while the hash chain still verifies (F-S9-05, DB-97).
- Given a restore from a backup older than an erasure Then the erasure is replayed before anyone can use the data (DB-98).
- Given an export Then it contains only the requester's workspace and every cell is safe in Google Sheets (DB-100, DB-95).
- Given an Admin, or an Owner without a fresh sign-in check Then export and delete are refused (SEC-45).
- Given Settings → Your data (first built in BP-04a) Then its export and delete links now open the working export and delete flows (F-S1-08 re-test).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-23-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-23 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
- Bug-register rows for BP-23 (home + also) with a passing test: 100% — `bugs_for.py BP-23 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-23-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
