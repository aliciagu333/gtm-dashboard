# BP-09: Owner approval: sequence approval, bulk approve, holds, Undo, notifications
Serves: R2, R12, R23, R35 | Decisions: D79, D81, D84, D97, D98, D104, D107, D108, D115, D116, D118, D410 | Phase: P6 | Depends on: BP-08 (merged)
Recommended effort: high
Status: approved, rewritten lean (D382, Alicia 2026-12-07; was reviewed D120, D122)

Lean mode (D197, D382): this prompt is Tier 1 almost end to end (approvals, notifications to self, mutation scope). Nothing is dropped: all tests-first, all contract rows with e2e, mutation scope on `src/lib/approval/**`. Only the stage-switch question UI and toast wording are Tier 2. Rare cases (network failure mid-batch, an account losing its trigger while the summary is open) beyond the tests below: docs/HARDENING_BACKLOG.md (BP-09 section). Do not read DECISIONS.md or BUG_PREVENTION.md whole.

<critical>
- Only the workspace Owner, signed in with Google in this browser and acting through a click, can create an approval; the approval function in the database worker refuses jobs, agents and anything else. Send approval is never delegable and replies are never bulk-approved.
- An approval covers exactly the content the Owner saw (content hash computed by the database worker from stored content); any later edit voids it for every unsent step.
- Bulk approve only covers accounts that meet 7+ of 10, have a fresh trigger (≤30 days), every required criterion and sourced Why rows; unusual items are held back; the summary always comes first.
- One founder per workspace (D118).
</critical>

<context>
Feature IDs covered: F-S3-15, F-S3-17, F-S3-18. Guardrail IDs: GC-A1, GC-A2, GC-A4, GC-A5, GC-A6, GC-A9.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-09` (prints only this prompt's rows). Tier 1 rows need a test before the code: all rows `python3 scripts/bugs_for.py BP-09` lists as Tier 1. Tier 2 rows are a reviewer checklist, not tests.
</bug_guards>

<objective>
The Owner approves an account's whole plan once, or a batch of fully qualified accounts after a clear summary, and can take it back until the first message leaves; nobody else and nothing automatic can approve a send.
</objective>

<scope>
In:
- Migrations: approvals (unique subject_type, subject_id, content_hash among rows not undone; a void sets undone_at), bulk_batches, notifications_outbox (in-app / browser / email-to-self, read_at, sent_at); upgrade fixture.
- State machine (D410): awaiting_owner → approved only with a live Owner approval; Undo before the first send returns the account to awaiting_owner and unsent steps to `ready` ("Needs review").
- Mutation scope: put approval functions in `src/lib/approval/` and add `src/lib/approval/**` to `tooling/mutation-scope.json` (activatedBy BP-09) and stryker.conf.json.
- `approve_sequence()`, `approve_bulk()`, reply-approval stub (single only) are the only write paths; triggers re-check the active Owner and session. Hash over the exact sequence shown, computed by the worker; the client sends only sequence id and version. Edits after approval void all unsent steps, which block until the Owner re-approves version n+1 with a diff.
- Approve on the deck (A); toast "Approved. First email {day time} their time to {name}. Undo"; counter "2 of 5 · 1 approved"; Undo until the first send; nothing shows "Approved" before the transaction commits.
- Forced pause on unusual items (new segment, new claim type, first touch to C-level, EU/UK/CA recipient, price or money claim, inbound-influenced draft, new sending domain = mailbox domain with no `sends` row of status sent): Approve enabled only after the evidence is opened.
- Bulk approve: Owner only; eligibility and hold-backs as in <critical>; summary lists companies, people, emails, LinkedIn steps, first and last start dates under the cap; focus to its heading; "Approve N" or "Approve N−1" with reasons; all-or-nothing per account, failed account excluded and named.
- Notifications: in-app list and browser notifications; optional email to the founder's own address via BP-03e's Gmail adapter, recipient always the signed-in founder, never anyone in `people` (lint + database test). BP-23 adds digests.
- Stage switch: each active account gets one "Keep or redraft for {stage}?" question; approved text keeps going unchanged.
Out: nudges and "Prepared by" (BP-32); scheduling and sending (BP-12a/b); reply approval cards (BP-15); Send to {Owner}, proposals, delegation (BP-32); sign-off links (BP-33).
</scope>

<steps>
1. Tests first, commit, record the hash in docs/build-log/BP-09.md. Then: migrations and functions → deck approve and Undo → unusual pause → bulk → notifications → stage switch.
2. `pnpm verify:fast` while building; `pnpm verify:full` once before the PR (includes mutation); CI's 3-browser e2e is the e2e run.
</steps>

## Interaction contract (all Tier 1: registry row + e2e checking screen and database)
| Control | Then |
|---|---|
| DECK.approve "Approve" (A) | approvals row with content hash, steps approved, audit; changed since shown → "This changed. Review again"; network failure → nothing marked approved |
| DECK.undo "Undo" (Owner only) | approvals.undone_at, steps back; after first send: no Undo, plain reason |
| DECK.evidence.open | review_actions.opened_evidence; enables Approve |
| BULK.open "Approve all" | summary, focus on heading; hidden with <2 eligible |
| BULK.confirm "Approve N" | "N approved, M held back"; changed accounts excluded and named |
| BULK.cancel / Esc | nothing approved; focus back on "Approve all" |
| STAGE.keep_redraft | Keep changes nothing; Redraft creates a new draft needing approval for unsent steps; expired → keep. Tier 2 for the question UI; the "approved text unchanged" and "Redraft needs re-approval" cases are Tier 1 tests |

<acceptance_tests>
All Tier 1 except the last item (tests first, unchanged):
- Approval from a job, an agent, or a page without the signed-in Owner's click is refused and writes no row (GC-A1); a background job calling the function or inserting an approval row directly is rejected by the database (GC-A6).
- Sequence approved with step 1 sent, step 3 edited in any tab: steps 2–4 blocked until the Owner re-approves version n+1 with a diff (GC-A2).
- Account at 6 of 10, without a fresh trigger, or missing a required criterion is not bulk-approved (GC-A4); regulated workspace with one unknown-compliance account shows "Approve N−1" and "Compliance not verified"; new segments, others' edits and unusual items are held back (GC-A5); a tier A account without a fresh trigger is never in bulk and never sends without the Owner's own approval (F-S2-20).
- Regenerating a draft voids any approval of it (Tier 1: BP-07 and BP-08 only return it to "Needs review"; this prompt owns the voiding).
- Undo before the first send: nothing sends; after the first send: no Undo (GC-A9).
- Unusual item with evidence unopened: Approve disabled.
- Toast names day, time in the recipient's zone and person; every Skip has a reason.
- Two Owner tabs approving at once: exactly one approval (DB-35); altered client content is ignored and the stored content hashed (UI-10).
- Bulk where one account fails mid-way: it is excluded and named, others approved, none half-approved (DB-46); 12 eligible accounts: summary always first, lists every company, person, email, LinkedIn step, start dates keep each day within the mailbox cap.
- Cancel or Esc in the summary approves nothing and returns focus.
- An approval creates one in-app notification; email-to-self whose recipient is not the signed-in founder, or is in `people`, is refused and the lint fails on any other route (D116).
- Stage switch with 3 active approved accounts: approved text is unchanged and a Redraft needs re-approval (D104, Tier 1); each account gets one "Keep or redraft for {stage}?" question (Tier 2).
</acceptance_tests>

Tests-ahead branch tests-ahead/bp-09 (8b98916, stacked on bp-08): all of it counts as Tier 1 except the bp-09-notify-stage cases for the stage-switch question UI states and UI-44 toast announcing, which are Tier 2 hardening; drop them if unfinished.

<checks>
Paste command and output: `pnpm verify:fast`; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-09 --check`; `python3 scripts/validate_context.py`.
</checks>

Design: tokens.css only, UI_COPY checklist, axe 0 violations, keyboard, 320 px.

<on_failure>
Resolution Loop (docs/STANDARDS.md §6): up to 3 approaches, then a fallback that meets the requirement; record a D# from your block. Fix wrong tests yourself (D140); never weaken a safety rule. Stop for Alicia only for money, an account or her own sign-in.
</on_failure>

<when_done>
Reviewer agent (full Tier 1 checklist) → docs/build-log/BP-09.md (tests-first hash, D#s, build time start to merge) → docs/build_queue.json → BUILD_LESSONS line if useful → PR.
</when_done>
