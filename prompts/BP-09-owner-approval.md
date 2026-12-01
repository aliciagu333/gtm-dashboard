# BP-09: Owner approval: sequence approval, bulk approve, holds, proposals, Undo
Serves: R2, R12, R23, R35 | Decisions: D79, D81, D84, D97, D98, D104, D107, D108, D115, D116 | Phase: P6 | Depends on: BP-08 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M68), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Only the workspace Owner, acting in a live session, can create an approval; the database refuses anything else. Send approval is never delegable, and replies are never bulk-approved.
- An approval covers exactly the content the Owner saw (server-computed content hash); any later edit voids it for every unsent step.
- Bulk approve only covers accounts that meet 7+ of 10, have a fresh trigger, every required criterion and sourced Why rows; unusual items are held back; a summary always comes first.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/GUARDRAILS_CODE.md section A (GC-A1, A2, A4, A5, A6, A9) and the canSend order
- docs/spec/DATA_MODEL.md §3c (approvals, bulk_batches, owner_requests, review_actions), §4 (sequence step path, edits after approval), §5 (approve_sequence(), approve_bulk() functions)
- docs/design/SCREENS_SPEC.md §4 (After Approve, Approve all summary), §7 (Send to {Owner}, waiting / returned)
- docs/design/PERMISSIONS.md Sending rows; docs/design/FEATURES.md rows F-S3-11, F-S3-15, F-S3-17, F-S3-18
- docs/spec/AGENTS.md §6 (stage switch: "Keep or redraft for {stage}?"); docs/DECISIONS.md D104
Feature IDs covered: F-S3-11, F-S3-15, F-S3-17, F-S3-18. Guardrail IDs enforced: GC-A1, GC-A2, GC-A4, GC-A5, GC-A6, GC-A9.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-09`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-35 and EM-16 (approval bound to the exact bytes shown; two tabs approving at once create one approval), UI-10 (the client sends only the sequence ID and version; the server re-reads and hashes), UI-15 (double submit or replay creates nothing twice), DB-46 and UI-58 (bulk approve is all-or-nothing per account with a clear result, never includes hidden or ineligible rows), UI-16 and CC-31 (no optimistic "Approved" before the server confirms), UI-43 (Undo truly stops the first send), SEC-02 and UI-09 (every approval path checks the Owner inside the function), DB-39 (serialization retries), UI-01 (redirects not swallowed).
</bug_guards>

<objective>
The Owner approves an account's whole plan once, or a batch of fully qualified accounts in one click after a clear summary, and can take it back until the first message leaves — while nobody else, and nothing automatic, can ever approve a send.
</objective>

<scope>
In:
- Migrations: approvals, bulk_batches, owner_requests (DATA_MODEL §3c/§3e) and a minimal notifications_outbox (DATA_MODEL §3e) with RLS and isolation tests.
- Product-email path (D116): notifications_outbox rows are delivered by one transactional sender module (the mail sink until BP-09b wires Postmark); it can only address workspace users (memberships), never anyone in `people`, enforced by a lint (no import of the mail adapter or `people` in the sender module) and a database test. BP-23 adds digests and preferences on top.
- approve_sequence(), approve_bulk() and the reply-approval stub (single only) as the only write paths; triggers re-check the active Owner and session (GC-A1, GC-A6).
- Content hash over the exact sequence shown, computed on the server; edits after approval void approval for all unsent steps, which become blocked until the Owner re-approves version n+1 with a diff (GC-A2).
- Approve on the deck (A) for the Owner; "Send to {Owner}" for Admin and Member with waiting / returned states, one nudge a day, Owner's "Prepared by {name}" and "See changes" (F-S3-11).
- Forced pause on unusual items (F-S3-15): new segment, new claim type, first touch to C-level, EU/UK/CA recipient, price or money claim, draft influenced by inbound content, new sending domain — Approve enabled only after the evidence is opened.
- Bulk approve (F-S3-17): Owner only from Review accounts; eligibility per GC-A4; held back per GC-A5; summary (company names, people, emails, LinkedIn you send, first and last start dates under the cap); focus to the summary heading; "Approve N" or "Approve N−1" with held-back reasons.
- Deck feedback (F-S3-18): status line and toast "Approved. First email {day time} their time to {name}. Undo"; counter "2 of 5 · 1 approved"; Undo (Owner only) until the first send (GC-A9).
- Stage switch: each active account gets one "Keep or redraft for {stage}?" agent question; approved sequences keep their approved text (D104, F-S1-05 re-test).
Out (do NOT do): scheduling and sending (BP-12a/BP-12b); reply approval cards (BP-15); Owner away and delegation (BP-21); sign-off links (BP-22).
Be ambitious inside the scope: two Owners' tabs, an Admin editing during approval, an account that loses its trigger while the summary is open, and network failure mid-batch.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-09` row as failing tests; commit and tag `bp-09-tests-first`. → Gate: all fail for the right reason.
2. Approval functions, triggers, content hash, voiding on edit. → Gate: GC-A1, A2, A6 tests pass.
3. Approve on the deck, Undo until first send, deck feedback. → Gate: GC-A9 and F-S3-18 tests pass.
4. Send to {Owner}, waiting / returned, nudges, See changes. → Gate: F-S3-11 tests pass.
5. Unusual-item pause. → Gate: F-S3-15 tests pass.
6. Bulk approve with eligibility, holds and summary. → Gate: GC-A4, A5 and F-S3-17 tests pass.
7. Stage-switch "Keep or redraft" question. → Gate: approved text unchanged; one question per active account.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| DECK.approve | "Approve" (A) | Owner (Admin/Member: greyed, "Only {Owner} approves sends") | Card ready, not unusual or evidence opened | Presses it | Toast "Approved. First email {day time} their time to {name}. Undo"; next card | approvals row (single, content hash); steps approved; audit row | Changed since shown: "This changed. Review again"; network failure: nothing marked approved |
| DECK.undo | "Undo" in the toast or on the account | Owner | Approved, first send not yet out | Presses it | Back to "Needs review"; status line | approvals.undone_at; steps back; audit row | After first send: no Undo, plain reason |
| DECK.evidence.open | "Check this one" → open evidence | Owner | Unusual item | Opens the evidence | Approve becomes enabled | review_actions.opened_evidence | – |
| DECK.send_to_owner | "Send to {Owner} →" | Admin, Member (own) | Card ready | Presses it | Toast "Sent to {Owner} for approval"; item under "Waiting for {Owner}" | owner_requests row; audit row | Already waiting: disabled with age |
| WAITING.nudge | "Nudge" | Admin, Member | Waiting item | Presses it | "Nudged" | last_nudged_at; notification | Already nudged today: disabled with the reason |
| OWNER.see_changes | "See changes" | Owner | "Prepared by {name}" item | Opens it | Diff of what the preparer changed | None | – |
| OWNER.return | "Return with a note" | Owner | Prepared item | Writes a note, returns it | Item leaves the Owner's deck | owner_requests returned; note; audit row | Empty note refused |
| BULK.open | "Approve all" | Owner | 2+ eligible accounts | Presses it | Summary; focus on its heading | bulk_batches draft | Admin/Member: hidden; 0 eligible: hidden |
| BULK.confirm | "Approve N" in the summary | Owner | Summary shown | Presses it | Result: "N approved, M held back"; focus returns | One approval per account, all or nothing per account; audit rows | An account changed meanwhile: excluded and named |
| BULK.cancel | "Cancel" in the summary | Owner | Summary shown | Presses it or Esc | Summary closes; focus returns to the button | Nothing approved | – |
| STAGE.keep_redraft | "Keep" / "Redraft for {stage}" agent question | Owner | Stage switched, active account | Answers | Question closes | Keep: nothing changes; Redraft: new draft needing approval for unsent steps | Expired: keep (approved text continues) |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given an Admin When they post an approval through the API Then 403 and no row (GC-A1).
- Given a job with service credentials When it inserts an approval Then the insert fails (GC-A6).
- Given an approved sequence with step 1 sent When a Member edits step 3 Then steps 2–4 are blocked until the Owner re-approves version n+1 with a diff (GC-A2).
- Given an account at 6 of 10, or without a fresh trigger, or missing a required criterion When "Approve all" runs Then it is not approved (GC-A4).
- Given a regulated workspace with one account whose compliance is unknown When "Approve all" opens Then the button reads "Approve N−1" and the account is labelled "Compliance not verified"; new segments, others' edits and F-S3-15 items are also held back (GC-A5).
- Given an approval with the first send tomorrow When the Owner presses Undo Then nothing sends; after the first send there is no Undo (GC-A9).
- Given an unusual item When the Owner has not opened its evidence Then Approve is disabled (F-S3-15).
- Given "Send to {Owner}" from a Member Then the item appears in the Owner's deck as "Prepared by {name}", and the Member can never approve it (F-S3-11).
- Given every approval Then the toast names the day, time in the recipient's zone and the person, and Undo works until the first send; every Skip has a reason (F-S3-18).
- Given two Owner tabs pressing Approve at the same moment Then exactly one approval exists (DB-35).
- Given the client sends altered content with an approval request Then the server ignores it and hashes what it stored (UI-10).
- Given a stage switch with 3 active approved accounts Then each gets one "Keep or redraft for {stage}?" question and their approved text keeps going unchanged (D104).
- Given a bulk approve where one account fails a check mid-way Then that account is excluded and named, the others are approved, and no account is half-approved (DB-46).
- Given a bulk approve of 12 eligible accounts When the summary opens Then it is always shown before anything is approved, lists every company, person, email and LinkedIn step, and the first and last start dates keep every day's total sends within the mailbox cap (F-S3-17).
- Given a tier A account without a fresh trigger (≤30 days) Then it is never in a bulk approve and never sends without the Owner's own approval (F-S2-20, GC-A4 re-test).
- Given a "Nudge" press Then one notifications_outbox row is created for the Owner and delivered by the transactional sender; Given a notification addressed to an email in `people` Then the sender refuses it and the lint fails on any import of the mail adapter (D116, BR-6).
- Given an Owner pressing "Return with a note" Then the item leaves the Owner's deck and the preparer sees the note (OWNER.return).
- Given "Cancel" or Esc in the bulk summary Then nothing is approved and focus returns to "Approve all" (BULK.cancel).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-09-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-09 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 18/18 — pasted output.
- Bug-register rows for BP-09 (home + also) with a passing test: 100% — `bugs_for.py BP-09 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-09-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
