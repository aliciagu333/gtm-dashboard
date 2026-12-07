# BP-23: Notifications digest and data rights (export and delete)
Serves: R23, R25, R29 | Decisions: D99, D100, D101, D115, D116, D118, D560–D564, lean mode (D565) | Phase: P6a | Depends on: BP-20 (passing)
Recommended effort: high (main work is Tier 1: data deletion, erasure, export, restore). Tier 1 prompt.
Status: approved; rewritten lean 2026-12-07 (D565). Rare cases moved to docs/HARDENING_BACKLOG.md (section BP-23).

Feature IDs covered: F-S9-04 (Must), F-S9-05.

<objective>
Founders get only the alerts that matter plus one calm daily digest, and anyone (founder or prospect) can have their data exported or erased completely, except the record that stops them being emailed again.

</objective>

## Tier 1 rules this touches (verbatim)
- Deleting a workspace or a person removes everything (on-device database, every Drive backup version, local run log) except the minimal suppression record (hashed address and reason), which survives every deletion, backup and restore.
- Exports are built in the browser and downloaded straight to the founder's computer: never uploaded anywhere, safe to open in Google Sheets, only after a fresh Google sign-in click (within 5 minutes, SEC-45).
- Notifications carry no message bodies and go only to the signed-in founder (in the app, as a browser notification, or as an email to their own address; D116 as amended by D118). Real-time alerts are limited to six types; there is no single "all off" for safety alerts.
- Audit rows hold only opaque ids and salted hashes, never a name, email, domain or body; erasure never rewrites audit rows (the chain hashes `subject` and `detail` and the append-only trigger rejects updates; D564, DB-97).
- v1 has one founder per workspace (D118): every control is the Owner's.
- Never send any message; the digest email goes only to the founder's own address through their own Gmail.

## Must work
1. Digest at the founder's chosen local time (browser IANA zone, DST-safe), shown when the app is open then or at next open, optionally emailed to the founder's own address; counts per type, no bodies. Real-time only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out, send failure or bounce spike. `notify()` is the only way to raise a real-time alert; a lint and the sender refuse any other type or recipient. A "When the app is closed" note explains the Reply watcher labels and booking-tool reminders.
2. Full workspace export: CSV (via `src/lib/ui/csv.ts`) plus one JSON in a store-only .zip we write ourselves (CRC-32, no new dependency). Chromium streams to the chosen file; Firefox and WebKit build from per-table chunks and say "Use Chrome for very large exports" above about 1 GB. Only this workspace; no AI key, Google token, pepper or device secret.
3. Step-up `recentSignIn(5 min)` in `src/lib/auth` (Google popup from the click, time in memory only) gates export, workspace deletion and every DSR completion.
4. Workspace deletion: list Drive first (unreachable: touch nothing); write a `deleting` marker and the pepper to the keep store; delete every backup version, the sending lock file and local run log, the device database last. An interrupted run is finished at the next open ("Not finished, retry"). Only suppression hashes, the erasure log and the pepper stay; a later sign-up merges them back. A second open tab closes its data first.
5. Per-person export and erasure within 30 days via `dsr_requests`: `erase_person()` (DATA_MODEL §8) across people, claims, bodies, replies, kit mentions and run-log entries (`agent_runs.person_ids`); audit rows untouched. Take and verify a fresh backup first, then delete older Drive versions holding the person; if verification fails, stay In progress and delete nothing. Hashed id goes to `erasure_log`, replayed on every open and restore before any screen reads people (DB-98). Copies in the founder's own Gmail are theirs and untouched; the confirmation says so.
6. "Your data" page buttons replace BP-04a's explainer, with a plain list of where data lives (this device, your Google Drive, Anthropic with your key).

## Interaction contract (Tier 1 controls: each needs a registry row and an @ctl e2e asserting screen and database)
| Contract ID | Control | Then (screen, data) | Error |
|---|---|---|---|
| NOTIF.digest.time | Digest time + zone, "Also email it to me" | saved, next time shown; `notif_prefs`, audit row | – |
| DATA.export | "Export all data" | progress, .zip downloads; export logged, no file kept | sign-in older than 5 min: asks for the click; blocked download: "Allow downloads and try again" |
| DATA.delete_ws | "Delete this workspace" (type the name, sign-in click, confirm) | signed out, "Deleted, only the do-not-email list was kept"; audit entry kept in the suppression store | other tab open: closes its data first; Drive unreachable: nothing deleted, retry offered |
| DSR.log | "Log a request" (person, export or delete) | request listed with due date (+30 days); `dsr_requests` row, audit row | person not found: search by email hash |
| DSR.complete | "Run erasure" / "Download export" | status Done with date; audit row | person also opted out: suppression kept and stated |

<bug_guards>
Run `python3 scripts/bugs_for.py BP-23` (prints only this prompt's rows). Tier 1 rows each become a test, committed before the code; Tier 2 rows are a reviewer checklist, not tests (D197).
</bug_guards>

<acceptance_tests>
## Acceptance tests (all Tier 1; tests-first commit, hash recorded in docs/build-log/BP-23.md)
- Real-time alerts fire only for the six types; digest at chosen zone time or next open; no "all off" (F-S9-04).
- Any notification, in the app or emailed, has no draft or reply body and is addressed only to the signed-in founder; the lint and sender refuse any other type or recipient (D116).
- Workspace deletion removes the device database, every Drive version, lock file and run log; only suppression records remain; a failed run is finished at the next open (F-S9-05, D562).
- Per-person erasure completes within 30 days, replaces older Drive versions, leaves audit rows unchanged, `verifyAuditChain` passes, and a scan of audit `subject` and `detail` finds no name, email, domain or body (DB-97).
- A restore from a backup older than an erasure replays the erasure before anyone can use the data, from the keep store on this device and from the Drive `erasure` file on another device (DB-98).
- Erasure of a person who also opted out keeps the suppression and says so (F-S9-05).
- A workspace deleted and re-signed-up with the same Google account still suppresses a previously opted-out person, because the kept pepper reproduces the hash (D561).
- Export on Chromium, Firefox and WebKit downloads a valid .zip with the same files; only this workspace, no AI key or Google token, every cell safe (DB-100, DB-95, UI-67, SEC-31).
- Export, deletion or DSR completion without a sign-in click in the last 5 minutes asks for the click and does nothing (SEC-45).
- "Your data" export and delete links open the working flows (F-S1-08 re-test).
</acceptance_tests>

## Spec excerpts needed (inline, nothing else to read)
- DATA_MODEL §3e: `notif_prefs` (digest time, IANA zone, also-email flag, one row per membership), `dsr_requests`, `erasure_log` (hashed identifier, requested_at, completed_at); constraints and an upgrade fixture (BP-01a).
- Keep store (D560, D561): a separate browser IndexedDB database outside PGlite and never in a backup, plus BP-13's add-only Drive suppression file and a sibling add-only `erasure` file; both hold only suppression hashes with reason and date, erasure hashes and the per-founder pepper (D169). Every open merges both into the database and replays the erasure log.
- Drive backups: 20 recent plus daily for 30 days; key store never backed up. BP-09's `notifications_outbox` is the channel; BP-19's weekly lessons email stays separate and obeys the same "also email me" flag.

## Out of scope
Per-type notification toggles and "pause real-time" (BP-29); 12-month retention purge (BP-29); any server, upload or third-party storage; the extreme cases in HARDENING_BACKLOG (2 GB export on a low-memory laptop, erasure while a send is scheduled, and similar).

<checks>
Effort high. `python3 scripts/bugs_for.py BP-23` prints only this prompt's rows: Tier 1 rows each need a test; Tier 2 rows are a review checklist. Use `pnpm verify:fast` while building and `pnpm verify:full` once before the PR; CI runs the three-browser e2e. Do not run the 3-browser e2e locally as well. Tier 1 evidence: paste the commands and output. Record the tests-first commit hash, D# entries (block D560–D569) and any needs-alicia item in docs/build-log/BP-23.md. On a failure, resolve it yourself (docs/STANDARDS.md §6), record a D#, and never weaken a safety rule.
</checks>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 approaches, then a fallback that still meets the requirement) and record a D# from your block. Never weaken a safety rule (GUARDRAILS_CODE) or remove a check. If a test or rail is wrong against the specs, fix it with evidence and record why (D140).
</on_failure>
