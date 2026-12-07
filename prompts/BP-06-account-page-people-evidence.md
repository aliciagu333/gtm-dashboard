# BP-06: Account page, people finder, evidence cards, email verification
Serves: R2, R4, R8, R23, R31, R35 | Decisions: D79, D96, D97, D101, D108, D112, D115, D118, D380, D381 | Phase: P6 | Depends on: BP-05b (merged)
Recommended effort: medium
Status: approved, rewritten lean (D382, Alicia 2026-12-07; was reviewed D120, D122)

Lean mode (D197, D382): build the happy path plus the common errors below. Tier 1 = the events log, the email-valid-to-queue rule, the queued → awaiting_owner guard, safe rendering and Unicode names: keep their tests-first. Everything else is Tier 2: tests are written with the code, no tests-first commit, no tag, no per-control e2e. Extend the founder-journey e2e with "open an account". Rare cases are in docs/HARDENING_BACKLOG.md (BP-06 section). Load docs/INDEX.md and CLAUDE.md only; do not read DECISIONS.md or BUG_PREVENTION.md whole.

<critical>
- Every fact links to its source; stale reasons are greyed and never used in a new draft; a missing fact is named ("We couldn't confirm their budget"), never "N/A".
- No contact gets an email address unless the verification adapter says valid or the Owner confirms it. People come only from non-LinkedIn public sources or the founder's own data.
- An account enters review only with a sourced Why them and Why now.
- One founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map for BP-32.
</critical>

<context>
Feature IDs covered: F-S2-04, F-S2-05, F-S2-06, F-S2-07, F-S2-09, F-S2-22. Guardrail IDs: none directly (re-tests GC-G1, GC-F4).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-06` (prints only this prompt's rows). Tier 1 rows need a test before the code: AI-43, SEC-10, UI-62, UI-93. Tier 2 rows are a reviewer checklist, not tests.
</bug_guards>

<objective>
A founder opening an account sees why this company needs them now, who to contact and why, and the source behind every fact, with every address verified before it can be used.
</objective>

<scope>
In:
- Migrations: `events` (append-only learning log, LEARNING §1 fields plus type `evidence_wrong`; a trigger rejects every UPDATE and DELETE except through `erase_person()`, which sets a transaction-local flag and may only null `person_id`; a plain `UPDATE events SET person_id = null` is rejected), `proof_items`, `account_hypotheses`; `people.email_status` gains `founder_confirmed` plus `email_verified_via`, `email_checked_at`, `email_confirmed_by`; upgrade fixture.
- State machine: add to BP-05a's account trigger the guard queued → awaiting_owner (sourced Why them and Why now, every contact's email valid or founder_confirmed, no expired criterion left un-re-tiered). BP-07 adds the ready-sequence part.
- One fixed route `/accounts/view?id=…` (search param read inside Suspense; no dynamic or intercepting route, UI-32); BP-05b's list row opens it.
- Account page: Why now / Why them / Best person lines each linking to an evidence card; timeline; per-person "Where this came from" panel (sources, and sent messages from BP-12b on). One draft-input query (BP-07 reads only this) excludes stale cards, cards flagged Wrong and sources with injection_suspected.
- Evidence card: claim, verified quote, date and age, "Source no longer available" when the latest re-check is not_found or blocked, "Wrong" flag (writes an `evidence_wrong` event, criterion becomes unknown, account re-tiered, Undo), gap notes, disconfirming evidence. Strength words Strong (2+ independent sources) / Some (1) / None; never a number.
- Agent 5 (Hypothesis + Why writer): one-sentence hypothesis; Why them / Why now / Why you (pre-seed: "What you'd build together" and "What argues against"), each row citing cards; proof only within its permission level (anonymized: customer not named); "All 10 criteria" drawer lists met / not met / unknown with source.
- Agent 6 (contact finder): 1–3 contacts by stage (pre-seed problem owner + daily user; seed champion + economic buyer; Series A+ 3–5 across 2+ functions), each with a role reason and a non-LinkedIn source ≤6 months old; missing buying-group roles recorded.
- Email verification adapter at $0: syntax; MX via BP-03e's DNS-over-HTTPS helper; bundled disposable-domain list; role addresses flagged. Valid only when those pass AND the exact address is on a logged public source or in the founder's Gmail history. "I confirm this address" (Owner, audited) counts as valid. A deterministic fake for tests. DNS failure → unverified, "Couldn't check right now".
- Region per person from a sourced fact or the founder; unknown stays unknown.
- Spike: with a recorded fetch of a domain that redirects, check whether the result `url` is the final URL; record the answer in your D# block. If it is not final, WEB-33 uses its register fallback.
Out: drafts (BP-07); review deck (BP-08); buying-group view and CRM import (BP-25); paid enrichment (BP-30).
</scope>

<steps>
1. Tier 1 tests first (list under Tier 1 tests), commit, record the hash in docs/build-log/BP-06.md (cloud can't push tags). Then build: migrations and guard → page and cards → agents 5 and 6 → verification adapter → states, axe, 320 px.
2. Verify: `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; CI runs the 3-browser e2e (do not also run it locally).
</steps>

## Interaction contract
Tier 1 controls (registry row + e2e): PERSON.email.verify, PERSON.email.confirm, PERSON.region.set. PERSON.region.set is also Tier 1 (region feeds the legal gates). Others (ACCT.header.link, ACCT.criteria, CARD.source, CARD.wrong, ACCT.lineage, PERSON.find_more) are Tier 2: mark `"tier": 2` in tests/contracts/registry.json; PERSON.find_more refuses over the cost cap with the reason (enforced by the action wrapper's cost reservation, already tested).
| Control | Then |
|---|---|
| PERSON.email.verify "Verify again" | status updates + audit; provider down: plain message, status unchanged |
| PERSON.region.set | saved to people.region + audit; unknown stays unknown, asked at send time |
| PERSON.email.confirm "I confirm this address" | `founder_confirmed`, audit names who vouched |

<acceptance_tests>
Tier 1 (tests first, unchanged):
- Update or delete of an `events` row by any role is denied; plain `UPDATE events SET person_id = null` is rejected; `erase_person()` nulls only that person's person_id and changes nothing else.
- Address with valid syntax and MX, published on a logged public page → valid; same address published nowhere and not in Gmail history → unverified and cannot be queued; disposable domain, no MX or bad syntax → invalid; DNS failure → unverified; Owner confirms → can be queued and audit row names the Owner.
- Account without a sourced Why them or Why now cannot move queued → awaiting_owner; the gap is shown.
- Two people named Jane Lee at different companies, or a former employee, are never merged or attributed to the wrong account (AI-43).
- Every contact comes from a non-LinkedIn public source or the founder's own data (no LinkedIn-derived data); a region left unset stays unknown.
- Stored XSS strings and zero-width/bidi/RTL names render safely and normalised (SEC-10, UI-62, UI-93).

Tier 2 (with the code):
- Why now, Why them and Best person each link to a card whose source URL resolves and whose quote is on the page; a card past its age limit is greyed and absent from the draft-input query; a fact not confirmed reads "We couldn't confirm …".
- 2 sources → "Strong", 1 → "Some", 0 → "None", no number.
- Flagging a card "Wrong" writes an event, makes the criterion unknown and re-tiers the account.
- Pre-seed shows "What you'd build together" and "What argues against"; no proof claim appears in pre-seed; anonymized proof never names the customer.
- "Where this came from" lists each source with date and link, and "No messages yet" (re-tested in BP-12b).
- Each stage's contact finder returns its roles, each with a reason and a non-LinkedIn source ≤6 months old.
- A domain that redirects to an acquirer or is parked is flagged and not researched as the original company (WEB-33, WEB-34).
- `/accounts/view?id=X` opened directly or refreshed renders; `pnpm build` exports with no dynamic or intercepting route.
</acceptance_tests>

Tests-ahead branch tests-ahead/bp-06 (d890a70): Tier 1 = the events, email-verify and migration-guard tests and the AI-43, SEC-10, UI-62, UI-93 bug tests. Tier 2 hardening, drop if unfinished: tests/bugs/AI-39, AI-41, AI-42, UI-32, WEB-33, WEB-34, the per-control e2e in bp-06-account.spec.ts beyond the two Tier 1 controls.

<checks>
Paste command and output: `pnpm verify:fast`; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-06` (prints only this prompt's rows; Tier 2 rows are a reviewer checklist); `python3 scripts/validate_context.py`.
</checks>

Design: tokens.css values only, UI_COPY checklist, axe 0 violations, keyboard path, 320 px.

<on_failure>
Resolution Loop (docs/STANDARDS.md §6): up to 3 approaches, then a fallback that still meets the requirement; record a D# from your block. Fix a wrong test or rail yourself with evidence (D140); never weaken a Tier 1 rule. Do not stop for Alicia unless it is money, an account, or her own sign-in.
</on_failure>

<when_done>
Reviewer agent → docs/build-log/BP-06.md (tests-first hash, D#s, per-prompt build time start to merge) → docs/build_queue.json → one line in docs/BUILD_LESSONS.md if something saved time → PR.
</when_done>
