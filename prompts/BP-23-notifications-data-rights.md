# BP-23: Notifications digest and data rights (export and delete)
Serves: R23, R25, R29 | Decisions: D99, D100, D101, D115, D116, D118 | Phase: P6 | Depends on: BP-20 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Deleting a workspace or a person removes everything — the on-device database, every Drive backup version and the local run log — except the minimal suppression record (hashed address and reason), which survives every deletion, backup and restore.
- Exports are built in the browser and downloaded straight to the founder's computer: never uploaded anywhere, safe to open in Google Sheets, and only after a fresh Google sign-in click.
- Notifications carry no message bodies and go only to the signed-in founder (in the app, as a browser notification, or as an email to their own address — D116 as amended by D118); real-time alerts are limited to the listed types, and there is no single "all off" switch for the safety alerts.
- The app can only notify while it is open; when it is closed, the optional Reply watcher's labels and the booking tool's own reminders cover the gap, and the screen says so plainly.
- v1 has one founder per workspace (D118): every control here is the Owner's.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S9-04, F-S9-05; docs/spec/DATA_MODEL.md §3e (notifications, dsr_requests), §8 Retention and erasure, §7 Audit log (pseudonymize after erasure)
- docs/design/SCREENS_SPEC.md §6 (weekly email), §1 (alerts); docs/DECISIONS.md D101 (audit rows pseudonymized after erasure), D116 (notifications only to the founder)
- FOUNDATION_ZERO_COST (Drive appDataFolder backups: 20 recent + daily for 30 days; key store never backed up); ARCHITECTURE_V2_INTEGRITY §5 (Reply watcher)
- BP-09 notifications (in-app list, browser notifications, email to self); the data-use notice and "Your data" page from BP-04a (buttons arrive here)
Feature IDs covered: F-S9-04 (Must), F-S9-05. Guardrail IDs enforced: none (re-tests GC-D4).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-23`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-97 (erasure pseudonymizes audit rows without breaking the hash chain), DB-98 (a restore never resurrects erased people: the erasure log is kept outside the restorable data and replayed after every restore), DB-95, SEC-31, UI-67 (every exported cell neutralized, including full-width and control characters), DB-100 (an export contains only this workspace and no secret: no AI key, no Google token), SEC-45 (export and delete need the Owner and a Google sign-in click within the last 5 minutes), DB-66 (digest times in the founder's zone), AI-37 (model text in emails and exports rendered safely), SEC-35 (security events alerted), UI-18 re-test (large exports streamed to the file, not held in memory).
</bug_guards>

<objective>
Founders get exactly the alerts that matter and one calm digest, and anyone — founder or prospect — can have their data exported or erased completely, except the record that keeps them from being emailed again.
</objective>

<scope>
In:
- Migrations: dsr_requests, notif_prefs, erasure_log (DATA_MODEL §3e, §8) with constraints and an upgrade fixture (BP-01a).
- Notifications (F-S9-04 Must part), built on BP-09's notifications (add notif_prefs): a digest at the founder's chosen time and zone, shown when the app is open at that time or at the next open after it, and optionally emailed to the founder's own address; real-time only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out, send failure or bounce spike; no bodies; the BP-15 and BP-17 alerts move onto this channel; a "When the app is closed" note explaining the Reply watcher labels and the booking tool's reminders.
- Data rights (F-S9-05):
  - Full workspace export: CSV files and one JSON file, streamed into a .zip and downloaded in the browser; contains no AI key, Google token or device secret.
  - Workspace deletion: deletes the on-device database, every backup version in Drive's appDataFolder, the sending lock file and the local run log; keeps only the suppression record (hashed address, reason, date) in a minimal store on the device and a minimal Drive file, so a later sign-up restores it; then signs out.
  - Per-person export and erasure within 30 days through dsr_requests (logged by the Owner): erase_person() per DATA_MODEL §8 across people, claims, bodies, replies, kit mentions and run-log entries via agent_runs.person_ids; audit rows pseudonymized; the next backup replaces every older version (older Drive versions holding the person are deleted, not left to age out); the hashed identifier goes into erasure_log, which is replayed after any restore.
- "Your data" page buttons (replacing BP-04a's explainer-only page) and a plain list of where data lives (this device, your Google Drive, Anthropic for AI calls with your key).
Out (do NOT do): per-type notification toggles and "pause real-time" (BP-29); 12-month retention purge (BP-29); any server, upload or third-party storage.
Be ambitious inside the scope: a 2 GB export on a low-memory laptop, an erasure while a send is scheduled, an erasure request for someone who also unsubscribed, a restore from a backup made before an erasure, and a deletion while a second tab is open.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-23` row as failing tests; commit and tag `bp-23-tests-first`. → Gate: all fail for the right reason.
2. Digest scheduling by zone, real-time types, email to self. → Gate: defaults match; no bodies; recipient is always the founder.
3. Workspace export with safe cells, streamed .zip download. → Gate: export opens cleanly in Google Sheets and contains no secret.
4. Workspace deletion across device, every Drive version, lock file and run log. → Gate: only suppression records remain anywhere.
5. Per-person export and erasure, run-log deletion, audit pseudonymization, backup replacement, erasure-log replay. → Gate: DB-97 and DB-98 pass.
6. "Your data" page. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| NOTIF.digest.time | Digest time picker (time + zone) and "Also email it to me" | Owner | Settings → Notifications | Picks a time | Saved; next digest time shown | notif_prefs; audit row | – |
| DATA.export | "Export all data" | Owner | Your data page | Clicks Google sign-in when asked | Progress, then the .zip downloads | Export logged (no file kept); audit row | Sign-in older than 5 min: asks for the click first; browser blocks the download: "Allow downloads and try again" |
| DATA.delete_ws | "Delete this workspace" | Owner | Your data page | Types the workspace name, clicks Google sign-in and confirms | Signed out; "Deleted — only the do-not-email list was kept" | Device data, every Drive backup version, lock file and run log deleted; suppression kept; audit (kept in the suppression store) | Other tab open: it closes its data first; Drive unreachable: nothing deleted, retry offered |
| DSR.log | "Log a request" (person, export or delete) | Owner | Your data page | Logs it | Request listed with due date (+30 days) | dsr_requests row; audit row | Person not found: searches by email hash |
| DSR.complete | "Run erasure" / "Download export" on a request | Owner | Request listed | Confirms | Status Done with date | erase_person() or export; audit row | Person also opted out: suppression kept and stated |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given default settings Then real-time alerts fire only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out and send failure or bounce spike; the digest appears at the chosen local time or at the next open after it; there is no single "all off" (F-S9-04).
- Given any notification, in the app or emailed Then it contains no draft or reply body and is addressed only to the signed-in founder (F-S9-04, D116).
- Given a workspace deletion Then the on-device database, every Drive backup version, the lock file and the run log are gone, and only suppression records remain (F-S9-05).
- Given a per-person erasure request Then it completes within 30 days, deletes the person, claims, bodies, replies, kit mentions and run-log entries, replaces older Drive backup versions, and pseudonymizes audit rows while the hash chain still verifies (F-S9-05, DB-97).
- Given a restore from a backup older than an erasure Then the erasure is replayed before anyone can use the data (DB-98).
- Given an export Then it contains only this workspace, no AI key or Google token, and every cell is safe in Google Sheets (DB-100, DB-95, UI-67).
- Given an export or delete without a Google sign-in click in the last 5 minutes Then it asks for the click and does nothing until then (SEC-45).
- Given Settings → Your data (first built in BP-04a) Then its export and delete links now open the working export and delete flows (F-S1-08 re-test).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-23-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-23 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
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
