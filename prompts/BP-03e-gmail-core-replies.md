# BP-03e: Gmail core: send once with our Message-ID, reply checks every 60 seconds, capture health, send sessions, Reply watcher
Serves: R2, R9, R12, R21, R23, R37 | Decisions: D84, D107, D108, D109, D118, D119, D162, D163, D164, D165 | Phase: P6 | Depends on: BP-03c (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- All Gmail access goes through one adapter with exactly `gmail.send` and `gmail.readonly`; never the drafts API; tokens in memory only (F-S4-02).
- An email is sent at most once: outbox row first, our own Message-ID, one Gmail call, an unclear result becomes send_unknown and is resolved by finding the Message-ID in Sent — never by resending automatically (GC-B6).
- A reply is checked for immediately before every send, and every 60 seconds while the app is open; capture that isn't healthy blocks sending (GC-J1). Outside production, mail goes only to Alicia's test addresses (BR-6).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- ARCHITECTURE_V2_INTEGRITY §1 items 2, 5, 6; §5 (Gmail, replies flagged as soon as they arrive, proof of send); §6 (sending integrity)
- docs/spec/GUARDRAILS_CODE.md §0, GC-B6, GC-J1; docs/spec/DATA_MODEL.md §0, §3c (sends, sequence_steps), §3d (replies), reply_checks; docs/design/FEATURES.md F-S4-02, F-S5-12
- Gmail API: messages.send (raw RFC 5322), history.list, messages.list with `rfc822msgid:` search, labels; Apps Script time-driven triggers and quotas
Feature IDs covered: F-S4-02, F-S5-12. Guardrail IDs enforced: GC-J1, GC-B6.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03e`. Every printed row becomes a test, committed and tagged before the code. Key rows: EM-01, DB-33 (double send on ambiguous failure), JOB-08 (a SENDING row left by a closed tab becomes send_unknown, never resent), EM-62 and EM-70 (Message-ID kept and found in Sent; search lag), EM-69 (reply 1 s before send), EM-25 and EM-26 (exact scopes, granted scopes checked), EM-06 (domain-policy errors are permanent), EM-22, EM-23, DB-93 (revoked access turns capture BAD and pauses sending), EM-31 and EM-68 (capture silently stopping; Gmail outages), EM-72 (quota back-off), SEC-48 (Google disabling our sign-in client pauses everything safely), SEC-54 (Reply watcher heartbeat), EM-73 (expired history checkpoint → full search), UI-97 re-test.
Locked files (BR-1): `tests/bugs/JOB-08.test.ts`, `DB-114.test.ts` and `UI-97.test.ts` already exist from earlier tags and must not change; put BP-03e's sends-row, two-device and send-session versions in new files (e.g. `tests/bugs/JOB-08.sends.test.ts`), which `bugs_for.py --check` also matches (D165).
</bug_guards>

<objective>
From the founder's own browser, the app can send an email exactly once, prove it was sent, and notice a reply within a minute — even in Spam — while a small optional helper keeps watching when the laptop is closed.
</objective>

<scope>
In:
- Migrations (D162): no earlier prompt creates the mail tables, so BP-03e does, from DATA_MODEL §3c/§3d with the §0 amendments: `mailboxes` (browser-first columns: address, scopes_granted, capture_status, last_check_ok_at, paused_reason, daily_cap, clean_days; no vault/provider/inbound columns), `sends` (outbox: unique send_key, message_id fixed at creation, gmail_message_id, thread_id, recipient, status, attempted_at, proof_source; BP-03e's own test sends use a `test:` send_key), `reply_checks` (one table, two kinds: `gmail` checkpoint with history_id + checked_at, and the manual-path answer BP-11 uses), `replies` and `reply_bodies` (reply text is untrusted and is read only through BP-03c's quarantine). person_id, account_id and step_id are nullable here; BP-05a links them to people/accounts and BP-07 to sequence_steps. Constraints and upgrade fixtures (BP-01a).
- Incremental consent for `gmail.send` + `gmail.readonly` (explained in plain words); scope check; revoked/expired handling.
- Gmail adapter (F-S4-02): base URL `https://www.googleapis.com/gmail/v1/…` (D163: the locked SEC-50 test allows only `www.googleapis.com` among Google API hosts; Google's docs show `gmail.googleapis.com`, which the CSP would block); send raw messages with our Message-ID and an `X-GTM-Id` header; read history; search Sent by Message-ID; read Inbox and Spam; nothing else may call Gmail (lint).
- Outbox and send worker (GC-B6): `sends` rows queued → sending → sent / failed_not_sent / send_unknown; one Gmail call; reconcile by Sent search with retries up to 10 minutes; a SENDING row older than the session becomes send_unknown; immediately before each Gmail call, search Sent for the row's Message-ID and, if it is there, mark the row sent (proof_source sent_folder) without sending (ARCHITECTURE §1 item 5, §6; DB-114); Owner card "Couldn't confirm this sent" (built here as a component, placed by BP-12a).
- Send sessions: sending runs only with a fresh token started by a click ("Start sending" / "Keep sending"), holding the BP-01b sending lock; nothing sends without that day's click.
- Reply capture (F-S5-12): history check on open, every 60 s while open, and immediately before each send; Inbox + Spam; matched by thread and sender to our sends; if the stored historyId returns 404, a full Inbox + Spam search since the last successful check runs first (EM-73); a human reply stops the account's unsent steps at once (a trigger on `replies` that, here, cancels every unsent `sends` row on the same thread or to the same sender; BP-07 extends it to the account's sequence_steps, D162) and raises a browser notification; auto-replies recognised by headers (no AI); capture health (GC-J1): last successful check time, healthy only after the first full check, stale after 5 minutes while sending.
- Reply watcher (optional, D119): a copy-to-your-account Google Apps Script template + guide; every 2 min (consumer) or 1 min (Workspace) it labels replies to `X-GTM-Id` threads "GTM ▸ Replied", marks them important, and writes a heartbeat label; Gmail search cannot match custom headers, so the script searches recent Inbox + Spam mail and reads each thread's `X-GTM-Id` header itself; its only output is Gmail labels (the app has `gmail.readonly` and `drive.appdata`, so it cannot read a file the script writes): the heartbeat is a hidden label whose name carries the last run time, renamed each run (D164); the app reads those labels first on open and shows "Reply watcher last ran …".
- DNS-over-HTTPS helper (`dns.google/resolve`) for MX, TXT (SPF, DMARC) and DKIM lookups, used by BP-06 and BP-11.
- Test addresses outside production (BR-6): `tooling/test-recipients.json`; any other recipient is refused before the Gmail call.
- **Human task (Alicia):** step 2.
Out (do NOT do): canSend checks and caps (BP-12a); scheduling and message building (BP-12b); reply triage with AI (BP-15); inbox setup screens (BP-11).
Be ambitious inside the scope: a crash right after Gmail accepts, a reply 1 second before a send, Sent search lag, a revoked grant mid-session, a 429 on history, and a laptop asleep during a session.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-03e` row as failing tests, using the fake Gmail with fault injection; commit and tag `bp-03e-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** add a second Gmail address she owns as a test recipient (or a `+test` alias of her own), add both to the OAuth test users, and run the Reply watcher guide once in her own Google account. Click-by-click guide. → Gate: a test email from localhost reaches her test address and her reply is flagged in the app within 60 s; the watcher labels it with the app closed.
3. Spike (BR-11): on her real Gmail, confirm the Message-ID we set is kept and `rfc822msgid:` finds it in Sent within 2 minutes (3 tries); also confirm from `localhost` that `www.googleapis.com/gmail/v1` answers with CORS (D163) and that a reply delivered to Spam shows in `history.list` (if not, the 60 s check adds an `in:spam` search); log in BUILD_LOG; fallback: reconcile by the Gmail message id returned from send, recorded as a D# (type: resolution). → Gate: spike result logged.
4. Consent, scope check and the Gmail adapter with its lint. → Gate: EM-25, EM-26 and the drafts-API lint pass.
5. Outbox, send worker, reconcile and the send_unknown card. → Gate: a forced crash after Gmail accepts gives exactly one email (GC-B6).
6. Send sessions with the lock and test-recipient guard. → Gate: BR-6 and DB-114 re-tests pass.
7. Reply capture, stop trigger, notification and capture health. → Gate: F-S5-12 and GC-J1 tests pass.
8. Reply watcher template, guide, heartbeat; DoH helper. → Gate: SEC-54 test passes; DoH fixtures parse SPF/DMARC/DKIM.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| GMAIL.connect | "Connect Gmail" (adds send + read) | Owner | Signed in, Gmail not yet allowed | Clicks, approves in Google's popup | "Gmail connected: {address}"; capture shows "Checking…" then "Healthy" | Scopes recorded; first check run; audit row | Partial scopes: "We need send and read to stop on replies"; admin block: trust guide |
| SEND.session.start | "Start sending" / "Keep sending" | Owner | Items due, token missing or expiring | Clicks | "Sending until {time}" | Fresh token; sending lock held; audit row | Another device holds the lock: move option (BP-01b) |
| SEND.unknown.decide | "It was sent" / "Send again" on "Couldn't confirm this sent" | Owner | send_unknown step | Chooses | Card closes | proof_source owner_confirmed, or a resend reusing the same send row and Message-ID, which first searches Sent again and re-runs canSend (fresh reply check, suppression, caps) once BP-12a exists; audit row | Found in Sent meanwhile: card closes itself |
| WATCHER.setup | "Set up Reply watcher" (guide) | Owner | Gmail connected | Follows the guide, presses "Check it works" | "Reply watcher running · last ran {time}" | Watcher heartbeat seen; audit row | No heartbeat within 5 min: what to check |
| CAPTURE.view | Capture status line on Settings → Sending | Owner | Gmail connected | Opens it | Last check, last watcher run, health in words | None | Unhealthy: the reason and one fix |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the code base When the scope lint runs Then only the Gmail adapter calls Gmail, the scopes are exactly gmail.send and gmail.readonly, no drafts-API call exists, and log and backup scans find no tokens (F-S4-02).
- Given Gmail accepts a send and the tab closes before saving Then exactly one email exists, the row becomes send_unknown, the Sent search finds the Message-ID and marks it sent with no resend (GC-B6, EM-01, JOB-08).
- Given the Sent search finds the message only on its third try Then it is marked sent and never resent (EM-70).
- Given a reply in Inbox or Spam from a contact while the app is open Then the account's unsent steps stop and a notification shows within 60 s (F-S5-12).
- Given a reply arriving 1 second before a due send Then the pre-send check finds it and the send is cancelled (EM-69, GC-C1 re-test).
- Given a newly connected inbox Then capture shows "Checking…" and turns healthy only after the first full check (F-S5-12).
- Given the Gmail check failing for 6 minutes with a step due Then the step is blocked with "Replies not checked" (GC-J1).
- Given revoked Gmail access or a password change Then capture turns BAD, sending pauses, and the founder sees what happened in plain words (EM-22, EM-23, DB-93).
- Given a 429 on history.list Then checks back off and the health line says "checking paused" (EM-72).
- Given a staging build When a send targets an address not in the test-recipient list Then it is refused before the Gmail call (BR-6, JOB-11).
- Given no click today When items are due Then nothing sends until "Start sending" is pressed (send sessions).
- Given no Reply watcher heartbeat for 31 minutes Then a warning shows, and sends still check Gmail first (SEC-54).
- Given a domain-policy 403 Then the send is failed_not_sent with the reason and not retried (EM-06).
- Given a queued send whose Message-ID is already in Sent When the worker picks it up Then it is marked sent (proof_source sent_folder) and Gmail receives no send call (ARCHITECTURE §1 item 5, DB-114, D165).
- Given a stored historyId that Gmail answers with 404 and a reply received meanwhile When the check runs Then a full Inbox + Spam search finds the reply, the queued sends on that thread stop, and capture turns healthy only after the full search (EM-73).
- Given any control in the contract When used Then the screen and database change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03e-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03e --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 16/16 — pasted output.
- Bug-register rows for BP-03e (home + also) with a passing test: 100% — `bugs_for.py BP-03e --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-03e-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
