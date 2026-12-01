# BP-01b: Google sign-in, Drive backup and restore, sending lock, action wrapper, "Where your data lives"
Serves: R1, R12, R16, R25, R37 | Decisions: D100, D107, D108, D118, D119 | Phase: P6 | Depends on: BP-01a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- "It saves" is a contract: "Saved" appears only after commit, and a backup counts only after it has been read back, checksum-matched and test-restored.
- A stale or broken backup can never overwrite newer local data; a new or wiped browser restores itself from the newest verified backup.
- Google tokens live in memory only; the backup never contains the AI key; every state change goes through one action wrapper (rail BR-3).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- ARCHITECTURE_V2_INTEGRITY §0 (four promises), §1 items 1–5 and 7, §3 (saving and backup), §4 (devices), §5 (Google sign-in), §7 (trust page)
- docs/spec/DATA_MODEL.md §0 (backups, devices tables); docs/design/SCREENS_SPEC.md §2 Setup (sign-in step), §8 shared rules; docs/design/UI_COPY.md
- Google Identity Services token model (popup, `hasGrantedAllScopes`, ~1-hour tokens renewed only from a user click); Drive API appDataFolder (`drive.appdata`, non-sensitive)
Feature IDs covered: F-S1-01. Guardrail IDs enforced: none new (GC-G4 re-tested: no tokens stored).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-01b`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-110 (never restore over newer data), DB-111 (verify before counting), DB-112 (interrupted upload), DB-113 (Drive full), DB-114 (sending lock), UI-96 (popup blocked), UI-97 (token expiry), UI-27 (token handling across tabs), SEC-53 (Workspace admin block), SEC-19 and DB-84 (scopes really granted), SEC-12 and DB-55 (no open redirect), UI-13, UI-28.
</bug_guards>

<objective>
A founder signs in with Google in one click, and from then on everything they do is saved, backed up to their own Google Drive, checked, and restored automatically on any browser — with a plain page that shows exactly where their data lives.
</objective>

<scope>
In:
- Google sign-in (F-S1-01): Google Identity Services token model in a popup started only from a click; scopes asked step by step (here: basic profile + `drive.appdata`; Gmail scopes are added in BP-03e); `hasGrantedAllScopes` checked; token kept in memory, expiry tracked, "Keep connected" one-click renewal 5 minutes before expiry; one tab owns the token and shares it with the others (UI-27). "Try with sample data" works with no sign-in.
- Action wrapper (BR-3, browser form): input validation, role check (v1: Owner), idempotency key, record version check, audit row, one transaction through the leader, typed result; lint bans writes outside it.
- Backups to Drive appDataFolder: compressed full dump with checksum, schema version, change counter and device id; 60 s after the last change, on tab hide (best effort), and "Back up now"; verify by download + checksum + restore into an in-memory database + row-count compare; keep the last 20 plus one per day for 30 days; prune older.
- Restore: on launch, if local is empty, or the local database is an ancestor of the newest verified backup (each backup records its parent backup id and device), restore automatically and say so; otherwise never auto-restore (change counters from different devices are not comparable): show a comparison and let the founder choose; manual "Restore a version" list; `beforeMigrate()` from BP-01a now makes and verifies a backup first.
- Devices, editing lease and sending lock: `devices` table mirrored in a Drive lock file holding one editing lease (device id, name, heartbeat every minute while open) that also covers sending; a device without the lease opens read-only with "Editing is on {device} — move it here?", which pulls the newest backup first and then takes the lease; a lease with no heartbeat for 5 minutes can be taken after the same pull (ARCHITECTURE_V2_INTEGRITY §4).
- Header status chip: "Saved · Backed up 2 min ago ✓" / "Not backed up" with one fix button; block sending after 24 h without a verified backup (enforced in BP-12a; flag exposed here).
- "Where your data lives" page (ARCHITECTURE_V2_INTEGRITY §7): where data is, storage status, last verified backup, connected Google account, buttons: Back up now, Download a backup file, Restore a version, Delete everything on this device, Disconnect Google.
- Workspace admin block (SEC-53): detect the admin-policy error and show the 2-minute "trust this app" guide; manual path remains possible.
- **Human task (Alicia):** see step 2.
Out (do NOT do): Gmail scopes and sending (BP-03e); styled shell (BP-02 restyles these screens); data export to CSV and full erasure flows (BP-23).
Be ambitious inside the scope: a backup interrupted by closing the tab, a stale backup from another device, a corrupted backup, Drive full, a blocked popup, a token expiring while a backup uploads, and two devices open at once.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-01b` row as failing tests, using the fake Google sign-in and fake Drive; commit and tag `bp-01b-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** create a free Google Cloud project with **no billing account**; configure the OAuth consent screen (External, app name, her support email, Testing status with her addresses as test users); create a Web OAuth client with origin `http://localhost:3000` (the staging and production addresses are added in BP-09b); enable the Gmail API and the Drive API (click-by-click guide; the client id goes into `.env.local`, it is not a secret). → Gate: Alicia signs in on localhost and the app shows her name.
3. Sign-in, scope check, token sharing across tabs, renewal, popup-blocked and admin-block messages. → Gate: UI-96, UI-97, SEC-53 tests pass.
4. Action wrapper and lint. → Gate: a planted direct write fails lint; the wrapper writes the audit row.
5. Backup writer, verifier and retention. → Gate: DB-111, DB-112, DB-113 tests pass.
6. Restore chooser, auto-restore on launch, pre-migration backup. → Gate: DB-110 and DB-103 tests pass.
7. Devices, editing lease and sending lock. → Gate: DB-114 and the two-device tests pass.
8. Header status chip and "Where your data lives" page with its buttons. → Gate: contract tests pass; axe 0.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| AUTH.google | "Continue with Google" | Signed-out visitor | Sign-in screen | Clicks, completes Google's popup | Today (or setup); name shown | Founder row created or matched; audit row | Popup blocked: how to allow it; scopes not granted: "We need Drive access to keep your work safe" with retry; admin block: the trust guide |
| AUTH.sample | "Try with sample data" | Signed-out visitor | Sign-in screen | Clicks | Sample workspace marked "Sample" | Sample database only; nothing can send | – |
| AUTH.keep | "Keep connected" | Owner | Token expires in ≤5 min | Clicks | Chip back to normal | New token in memory | Popup blocked: same help as sign-in |
| DATA.backup_now | "Back up now" | Owner | Signed in | Clicks | "Backing up…" then "Backed up just now ✓" | backups row with verified_at; audit row | Drive full or offline: plain reason, retry later |
| DATA.restore | "Restore a version" → pick → Confirm | Owner | ≥1 verified backup | Picks a version and confirms | Comparison (counts, dates) then "Restored" | Pre-restore backup made; data replaced; audit row | Older than local: explicit warning before confirm |
| DATA.download | "Download a backup file" | Owner | Signed in | Clicks | File downloads | Audit row | – |
| DATA.delete_device | "Delete everything on this device" → type DELETE → Confirm | Owner | Any | Confirms | Signed-out screen | Local database removed; Drive backups untouched; audit kept in last backup | Typing doesn't match: button stays disabled |
| DATA.disconnect | "Disconnect Google" | Owner | Signed in | Confirms | Signed-out screen | Token revoked; local data kept | – |
| DEVICE.move_send | "Move sending here" | Owner | Another device holds the lock | Confirms | "Sending is now on this device" | Newest backup pulled first; lock moved; audit row | Other device active in last minute: wait message with time |
| CHIP.fix | Fix button on "Not backed up" | Owner | Last backup failed | Clicks | The specific fix (sign in again, free Drive space, retry) | – | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a new visitor When they continue with Google Then they reach the app in ≤3 screens, the flow meets WCAG 3.3.8, and a blocked popup shows how to allow it (F-S1-01, UI-96).
- Given the founder declines the Drive scope Then real work stays disabled with a plain reason and a retry, and sample mode still works (SEC-19).
- Given a token expiring during a backup upload Then the upload waits, "Keep connected" appears, and nothing fails silently (UI-97).
- Given two tabs open When the token is renewed in one Then the other uses it without a second popup (UI-27).
- Given a truncated or checksum-mismatched backup Then it is marked failed, the previous verified backup stays current and the chip shows "Not backed up" (DB-111).
- Given the tab closed during an upload When reopened Then the backup resumes and is verified before sending is allowed (DB-112).
- Given Drive returns storage-full Then the chip shows the fix; Given 24 h without a verified backup Then the send-blocked flag is set (DB-113).
- Given local change counter 120 and the newest backup at 100 Then auto-restore is refused and a comparison is offered (DB-110).
- Given a wiped browser and a verified backup When the app opens Then data is restored automatically and the chip says "Restored from backup (time)" (DB-103).
- Given a migration about to run Then a verified backup is made first; Given that backup fails Then the migration waits (DB-109).
- Given two simulated devices Then only the lock holder can start sending; moving the lock pulls the newest backup first (DB-114).
- Given the Workspace admin-block error Then the trust-this-app guide shows and the manual path stays available (SEC-53).
- Given any backup, log or diagnostics record Then it contains no Google token and no `sk-ant-` string (GC-G4, SEC-52).
- Given any control in the contract When used Then the screen and database change as its row says (BR-2).
- Given device A with unsynced edits and device B holding the lease When A opens Then A is read-only until it pulls B's newest backup and takes the lease; Given two databases that are not ancestors of each other Then neither is restored over the other without the founder choosing from a comparison (DB-110).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-01b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-01b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
- Bug-register rows for BP-01b (home + also) with a passing test: 100% — `bugs_for.py BP-01b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-01b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
