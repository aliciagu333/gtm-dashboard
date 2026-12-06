# BP-13b: Data-safety drills: Safari purge, restore, backup verification, quota full, opt-outs survive restore
Serves: R12, R16, R23, R25, R37 | Decisions: D101, D107, D118 | Phase: P6 | Depends on: BP-13 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- This prompt proves the "it remembers, it saves" promises under failure, on real browser engines, before more features are built on top.
- An opt-out made at any time survives every restore; nothing can be sent to that person after any recovery path.
- v1 has one founder per workspace (D118).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- ARCHITECTURE_V2_INTEGRITY §0, §2, §3, §4, §11 (test plan: persistence, backup, concurrency, token suites)
- docs/spec/BUG_PREVENTION.md rows DB-101, DB-103, DB-110, DB-111, DB-112, DB-113, DB-114, SEC-48
- docs/ops/RUNBOOK.md (from BP-09b)
Feature IDs covered: none (proves the foundation). Guardrail IDs enforced: none new (GC-D1, GC-B6 and GC-J1 re-tested under failure).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-13b`. Every printed row becomes a test, committed and tagged before the drills. Key rows: DB-101 (opt-outs made after the latest backup are re-applied after a restore, before any send), SEC-48 (Google disabling our sign-in client: everything pauses safely and founders see what to do), re-tests DB-103 and DB-110.
</bug_guards>

<objective>
Every way a founder could lose data or be emailed wrongly after a failure is rehearsed automatically on Chromium, Safari's engine and Firefox — and each one ends with the data intact and nothing sent that shouldn't be.
</objective>

<scope>
In:
- Drill suite in `tests/drills/` run in `verify:full` on all three engines with the fakes:
  1. Safari purge: wipe site storage after 7 simulated days → auto-restore from Drive → counts match → sending blocked until restore verified.
  2. Stale backup: device A ahead of the newest backup → device B restores an older version → A refuses to be overwritten and offers a comparison.
  3. Corrupt backup: newest backup truncated → previous verified backup used → header shows the problem.
  4. Interrupted backup: tab closed mid-upload → reopen → resume and verify before sending.
  5. Drive full: backups fail → sending blocks after 24 h → fix clears it.
  6. Quota full on the device: write fails cleanly → nothing partial → plain message.
  7. Opt-out after backup: STOP arrives after the newest backup → restore → sending blocked until a Gmail search since the backup's time finishes; the opt-out and every manual suppression (merged from the Drive suppression file) are in place before any send (DB-101).
  8. Crash mid-send on each step of the send path → exactly one email or none, never two.
  9. Google disables our sign-in client (SEC-48): token calls fail → sending, checks and backups pause with a plain message; local data stays usable read-only; runbook steps listed.
  10. Two devices + two tabs sending at once → one email.
- A weekly live drill script for Alicia's own test accounts (D180): backup → wipe → restore → compare, plus the one reply-capture test email to her own address through the GC-J1 path (the only live email allowed; no email to any person in `people`, and no AI call, so no spend). The build runs it only against the fakes (dry run, logged in BUILD_LOG); the live run needs Alicia's own Google sign-in, so the builder opens one `needs-alicia` issue with a one-sentence ask and does not wait for it: the prompt passes on the dry run and the issue stays open until she runs it once.
- Runbook entries for each drill's real-world equivalent.
Out (do NOT do): new product features; any server or paid service.
Be ambitious inside the scope: combine failures (Safari purge while a send session was open; corrupt newest backup plus an opt-out in between).
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-13b` row as failing tests (drills); commit and tag `bp-13b-tests-first`. → Gate: all fail for the right reason.
2. Drills 1–6 (storage and backup). → Gate: all pass on three engines.
3. Drills 7–8 (opt-outs and sending under failure). → Gate: no drill ever produces a second email or an email to an opted-out person.
4. Drills 9–10 (Google client disabled; concurrency). → Gate: pass with plain messages.
5. Weekly live drill script and runbook entries. → Gate: the dry run on the fakes passes and is logged in BUILD_LOG; the live run is requested by a needs-alicia issue and logged when Alicia runs it (does not block the merge).
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no new controls; drills drive existing ones.
</interaction_contract>

## Acceptance tests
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

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-13b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-13b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 13/13 — pasted output.
- Bug-register rows for BP-13b (home + also) with a passing test: 100% — `bugs_for.py BP-13b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-13b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
