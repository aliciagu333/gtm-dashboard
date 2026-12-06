# BP-23: Notifications digest and data rights (export and delete)
Serves: R23, R25, R29 | Decisions: D99, D100, D101, D115, D116, D118 | Phase: P6 | Depends on: BP-20 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Deleting a workspace or a person removes everything — the on-device database, every Drive backup version and the local run log — except the minimal suppression record (hashed address and reason), which survives every deletion, backup and restore.
- Exports are built in the browser and downloaded straight to the founder's computer: never uploaded anywhere, safe to open in Google Sheets, and only after a fresh Google sign-in click.
- Notifications carry no message bodies and go only to the signed-in founder (in the app, as a browser notification, or as an email to their own address — D116 as amended by D118); real-time alerts are limited to the listed types, and there is no single "all off" switch for the safety alerts.
- The app can only notify while it is open; when it is closed, the optional Reply watcher's labels and the booking tool's own reminders cover the gap, and the screen says so plainly.
- v1 has one founder per workspace (D118): every control here is the Owner's.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S9-04, F-S9-05; docs/spec/DATA_MODEL.md §3e (notifications_outbox from BP-09, dsr_requests, notif_prefs and erasure_log, which §3e now lists, D560), §8 Retention and erasure, §7 Audit log (pseudonymize after erasure)
- docs/design/SCREENS_SPEC.md §6 (weekly email), §1 (alerts); docs/DECISIONS.md D101 and D564 (audit holds only opaque ids, so erasure never rewrites it), D116 (notifications only to the founder)
- FOUNDATION_ZERO_COST (Drive appDataFolder backups: 20 recent + daily for 30 days; key store never backed up); ARCHITECTURE_V2_INTEGRITY §5 (Reply watcher)
- BP-09 notifications (in-app list, browser notifications, email to self); the data-use notice and "Your data" page from BP-04a (buttons arrive here)
Feature IDs covered: F-S9-04 (Must), F-S9-05. Guardrail IDs enforced: none (re-tests GC-D4).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-23`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-97 (audit holds only opaque ids and the hash chain is never rewritten, D564), DB-98 (a restore never resurrects erased people: the erasure log is kept outside the restorable data and replayed after every restore), DB-95, SEC-31, UI-67 (every exported cell neutralized, including full-width and control characters), DB-100 (an export contains only this workspace and no secret: no AI key, no Google token), SEC-45 (export and delete need the Owner and a Google sign-in click within the last 5 minutes), DB-66 (digest times in the founder's zone), AI-37 (model text in emails and exports rendered safely), SEC-35 (security events alerted), UI-18 re-test (large exports streamed to the file, not held in memory).
</bug_guards>

<objective>
Founders get exactly the alerts that matter and one calm digest, and anyone — founder or prospect — can have their data exported or erased completely, except the record that keeps them from being emailed again.
</objective>

<scope>
In:
- Migrations: dsr_requests, notif_prefs (digest time, IANA zone from the browser, also-email-me flag; one row per membership), erasure_log (hashed identifier, requested_at, completed_at) (DATA_MODEL §3e, §8) with constraints and an upgrade fixture (BP-01a).
- The keep store (D560, D561): a small separate browser store (its own IndexedDB database, outside PGlite and never in a backup) plus BP-13's add-only Drive suppression file and a sibling add-only `erasure` file. Both hold only suppression hashes with reason and date, erasure hashes, and the per-founder hash pepper (D169), because without the pepper a new database could not match the kept hashes and a later sign-up would silently lose every opt-out. The pepper next to hashes is the accepted trade-off for the suppression exception, and the data page says what is kept. Every open merges both stores into the database and replays the erasure log before any screen reads people (DB-98).
- Notifications (F-S9-04 Must part), built on BP-09's `notifications_outbox` (add notif_prefs; D563): one `notify()` is the only way to raise a real-time alert, and a type outside the listed six can only land in the digest, with a lint and test. The digest is one daily summary of counts per type (no bodies) at the chosen local time (IANA zone, DST-safe, DB-66); BP-19's weekly lessons email stays separate, uses the same email-to-self channel and obeys the same "also email me" flag. Details: a digest at the founder's chosen time and zone, shown when the app is open at that time or at the next open after it, and optionally emailed to the founder's own address; real-time only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out, send failure or bounce spike; no bodies; the BP-15 and BP-17 alerts already use BP-09's channel, so they only gain the type filter and digest roll-up; a "When the app is closed" note explaining the Reply watcher labels and the booking tool's reminders.
- Data rights (F-S9-05):
  - Full workspace export (D562): CSV files and one JSON file, written by the shared CSV writer `src/lib/ui/csv.ts` (D171) into a .zip built by a small store-only writer of ours (CRC-32, no new dependency, so nothing to add to approved-packages.json). Chromium streams table by table to the chosen file (File System Access); Firefox and WebKit lack that, so they build the zip from per-table chunks into a Blob and, above about 1 GB estimated, say "Use Chrome for very large exports" before starting. Contains no AI key, Google token, pepper or device secret.
  - Step-up (SEC-45): BP-01b keeps no sign-in time, so this prompt adds `recentSignIn(5 min)` to src/lib/auth (a Google popup started from the click, time kept in memory only); export, deletion and every DSR completion call it.
  - Workspace deletion (D562): first lists Drive (unreachable: nothing is touched), writes a `deleting` marker and the pepper into the keep store, then deletes every backup version, the sending lock file and the local run log, and the on-device database last; a crash or a failed Drive call leaves the marker so the next open finishes it and the screen says "Not finished — retry". Keeps only the suppression record (hashed address, reason, date), the erasure log and the pepper in the keep store and the Drive files; a later sign-up on any device merges them back; then signs out. A second open tab closes its data first (BP-08's change channel).
  - Per-person export and erasure within 30 days through dsr_requests (logged by the Owner): erase_person() per DATA_MODEL §8 across people, claims, bodies, replies, kit mentions and run-log entries via agent_runs.person_ids; audit rows left untouched (opaque ids only, D564); the next backup replaces every older version (older Drive versions holding the person are deleted, not left to age out); the hashed identifier goes into erasure_log, which is replayed after any restore. Audit rows are never rewritten, because the chain hashes `subject` and `detail` and the append-only trigger rejects updates (BP-01a): instead every audit writer is limited to opaque ids and salted hashes, never a name, email, domain or body (lint plus a scan test), so deleting the person row leaves an unlinkable id and the chain still verifies (DB-97, D564). Order: take and verify a fresh backup (DB-111), then delete every older Drive version that held the person; if verification fails the request stays In progress and nothing is deleted. Copies in the founder's own Gmail are theirs and are not touched; the confirmation says so.
- "Your data" page buttons (replacing BP-04a's explainer-only page) and a plain list of where data lives (this device, your Google Drive, Anthropic for AI calls with your key).
Out (do NOT do): per-type notification toggles and "pause real-time" (BP-29); 12-month retention purge (BP-29); any server, upload or third-party storage.
Be ambitious inside the scope: a 2 GB export on a low-memory laptop, an erasure while a send is scheduled, an erasure request for someone who also unsubscribed, a restore from a backup made before an erasure, and a deletion while a second tab is open.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-23` row as failing tests; commit and tag `bp-23-tests-first`. → Gate: all fail for the right reason.
2. Digest scheduling by zone, real-time types, email to self. → Gate: defaults match; no bodies; recipient is always the founder.
3. Workspace export with safe cells, streamed .zip download. → Gate: export opens cleanly in Google Sheets and contains no secret.
4. Workspace deletion across device, every Drive version, lock file and run log. → Gate: only suppression records remain anywhere.
5. Per-person export and erasure, run-log deletion, audit opaque-id scan, backup replacement, erasure-log replay. → Gate: DB-97 and DB-98 pass.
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
- Given a per-person erasure request Then it completes within 30 days, deletes the person, claims, bodies, replies, kit mentions and run-log entries, replaces older Drive backup versions, and leaves audit rows untouched (opaque ids only) while the hash chain still verifies (F-S9-05, DB-97).
- Given a restore from a backup older than an erasure Then the erasure is replayed before anyone can use the data, from the keep store on this device and from the Drive file on another device (DB-98).
- Given a workspace deleted and a new one signed up with the same Google account Then a person who had opted out is still suppressed, because the kept pepper reproduces the hash (D561).
- Given an erasure Then no audit row is changed, `verifyAuditChain` still passes, and a scan of audit subject and detail finds no name, email, domain or body (DB-97, D564).
- Given an export on Chromium, Firefox and WebKit Then each downloads a valid .zip that opens, with the same files; Given a deletion that fails halfway Then the next open finishes it (D562).
- Given any code path that raises a real-time alert for a type outside the six, or addresses one to anyone but the signed-in founder Then the lint and the sender refuse (F-S9-04, D116).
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
- Acceptance tests passed: 13/13 — pasted output.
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
