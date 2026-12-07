# BP-13b: Data-safety drills: Safari purge, restore, backup verification, quota full, opt-outs survive restore
Serves: R12, R16, R23, R25, R37 | Decisions: D101, D107, D118, D480, D481 | Phase: P6 | Depends on: BP-13 (passing in docs/BUILD_LOG.md)
Recommended effort: high (Tier 1: backup, restore, send safety)
Status: lean rewrite (D200, D481). Same Tier 1 tests as before; combined-failure drills moved to docs/HARDENING_BACKLOG.md.

<critical>
- GC-D1, GC-B6 and GC-J1 are re-tested under failure; no drill may ever produce a second email or an email to an opted-out person.
- Proves the "it remembers, it saves" promises under failure, on real browser engines, before more is built on top.
- An opt-out made at any time survives every restore; nothing can be sent to that person after any recovery path.
- One founder per workspace (D118). No server, no paid service (R37).
</critical>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13b`: it prints the Home and Also rows to test (Tier 1) or check by review (Tier 2); ignore its Standing list, CI runs those. Do not open BUG_PREVENTION.md whole.
</bug_guards>

<objective>
Every way a founder could lose data or be emailed wrongly after a failure is rehearsed automatically on Chromium, WebKit and Firefox, and each ends with data intact and nothing sent that shouldn't be.
</objective>

<tier>
Whole prompt is Tier 1 (backup, restore, send safety). Tests first (the drills are the tests; commit hash in the build log), Tier 1 rows of `python3 scripts/bugs_for.py BP-13b` (Home and Also only), full reviewer checklist. No new UI controls, so no contract rows. Read only ARCHITECTURE_V2_INTEGRITY §0, §2, §3, §4, §11 and docs/ops/RUNBOOK.md.
</tier>

<must_work>
Drill suite in `tests/drills/`, run in `verify:full` on all three engines with fakes:
1. Safari purge: storage wiped after 7 simulated days, auto-restore from Drive, counts match, sending blocked until verified (DB-103).
2. Stale backup: device A ahead of the newest backup, device B restores an older one, A is never overwritten and is offered a comparison (DB-110).
3. Corrupt backup: truncated newest, previous verified backup used, header shows the problem (DB-111).
4. Interrupted backup: tab closed mid-upload, reopen, resume/restart and verify before sending (DB-112).
5. Drive full: backups fail with a plain message, sending blocks after 24 h, freeing space clears it (DB-113).
6. Device quota full: write fails cleanly, nothing partial, plain message.
7. Opt-out after backup: STOP after the newest backup, restore, `restore_hold` (BP-13) blocks sending until the Gmail search since the backup's time finishes; the opt-out and every manual suppression (from the Drive file) are in force before any send (DB-101).
8. Crash injected at each step of the send path: exactly one email or none (GC-B6).
9. Google disables our sign-in client (SEC-48): sending, reply checks and backups pause with a plain message, local data stays readable, runbook steps listed.
10. Two devices and two tabs due to send the same step: one email (DB-114).
Also: a weekly live drill script for Alicia's own accounts (backup, wipe, restore, compare, plus the one GC-J1 reply-capture test email to her own address; no email to anyone in `people`, no AI call, D480). The build runs it only against fakes (dry run, logged). The live run needs her sign-in: open one `needs-alicia` issue with a one-sentence ask, do not wait; the prompt passes on the dry run. Add a RUNBOOK entry per drill.
</must_work>

<out_of_scope>
New product features; any server or paid service. Combined-failure drills (Safari purge during an open send session; corrupt backup plus an opt-out in between) are in docs/HARDENING_BACKLOG.md.
</out_of_scope>

<acceptance_tests>
- Given site storage wiped after 7 simulated days When the app opens Then data is restored from the newest verified backup, counts match, and sending stays blocked until the restore is verified (DB-103).
- Given device A ahead of the newest backup When device B restores an older version Then A is never overwritten and is offered a comparison (DB-110).
- Given a truncated newest backup Then the previous verified backup is used and the header shows the problem (DB-111).
- Given a STOP reply after the newest backup When that backup is restored Then the opt-out is re-applied before any send and no email reaches that person (DB-101).
- Given a crash injected at each step of the send path Then each run ends with exactly one email or none (GC-B6 re-test).
- Given Google disabling our sign-in client Then sending, reply checks and backups pause with a plain message, local data stays readable, and nothing is lost (SEC-48).
- Given two devices and two tabs due to send the same step Then exactly one email is sent (DB-114 re-test).
- Given a tab closed mid-upload When the app reopens Then the upload resumes or restarts, is verified, and sending waits until it is (DB-112).
- Given Drive full Then backups fail with a plain message, sending blocks after 24 h, and freeing space clears the block (DB-113).
- Given the device's quota full Then the write fails cleanly with nothing partial and a plain message (ARCHITECTURE_V2_INTEGRITY §3).
- Given a restore of any kind Then `restore_hold` (BP-13) blocks sending until the Gmail search and Drive suppression merge finish, with a manual suppression made after the backup still in force (DB-101).
- Given the weekly drill script on the fakes Then it completes without any live call and the live email path is the GC-J1 test address only.
- Given the drill suite Then it runs on Chromium, WebKit and Firefox inside `verify:full` (CC-35).
</acceptance_tests>

<checks>
Tier 1 parts keep: acceptance tests carry `@spec:` tags and contract rows have state drivers, all in the tests-first commit; `git diff <tests-first-hash> -- tests/acceptance tests/bugs tests/contracts tooling/rail-fixtures` shows no change after it; Tier 1 KPIs: acceptance tests passed N/N and controls without a proven contract test = 0.
Evidence in docs/build-log/BP-13b.md: `pnpm verify:fast` while building; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-13b --check`; `python3 scripts/validate_context.py`; the dry-run output. Rely on CI for 3-browser e2e. Reviewer agent in fresh context.
</checks>

<on_failure>
Docs/STANDARDS.md §6 loop: up to 3 different approaches, then a fallback that still meets the requirement, recorded as a D# from your block (D140). Never weaken a safety rule or edit a test to fit code; if a test is wrong against the spec, fix it with evidence and a D#. A prompt is never half-passed.
</on_failure>

<when_done>
Log to docs/build-log/BP-13b.md (tests-first commit hash), update docs/build_queue.json and docs/BUILD_LESSONS.md.
</when_done>
