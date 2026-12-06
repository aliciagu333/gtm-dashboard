# BP-06: Account page, people finder, evidence cards, email verification
Serves: R2, R4, R8, R23, R31, R35 | Decisions: D79, D96, D97, D101, D108, D112, D115, D118 | Phase: P6 | Depends on: BP-05b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every fact on an account links to its source; a stale reason is greyed and never used in a new draft; missing facts are named ("We couldn't confirm their budget"), never shown as "N/A".
- No contact gets an email address unless the verification service says it is valid: guessed, risky or unverified addresses never reach the queue. People come only from non-LinkedIn public sources or the founder's own data.
- An account enters review only with a sourced Why them and Why now (F-S2-22).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §4 Account card (the deck's evidence part: hypothesis, Why rows, All 10 criteria) and the account page parts of §5; docs/design/DESIGN_V2.md §3 Accounts
- docs/spec/AGENTS.md §1 EvidenceCard, §3 agents 5 (Hypothesis + Why writer) and 6 (contact finder), §4 (stage Why rows and contacts per account), §0 rule 8 (review-queue gate)
- docs/spec/DATA_MODEL.md §3b (people, evidence_claims, criterion_checks, account_hypotheses, proof_items), §6 permission rules (enforced by the action wrapper)
- docs/design/STAGE_PLAYBOOKS.md §3 (contacts per account by stage), §4 (message stance for Why rows)
- docs/DECISIONS.md D101 (LinkedIn URL only if founder-entered or linked from the company's own site), D112 (tool choices are Claude's)
Feature IDs covered: F-S2-04, F-S2-05 (Must), F-S2-06, F-S2-07, F-S2-09, F-S2-22. Guardrail IDs enforced: none directly (re-tests GC-G1, GC-F4).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-06`. Every printed row becomes a test, committed and tagged before the code. Key rows: AI-41 (stale evidence greyed and excluded from drafts), AI-43 (person mix-ups: same name, former employee, wrong company), WEB-33 and WEB-34 (a domain that redirects to an acquirer, or a parked or for-sale domain, is flagged, not treated as the company), AI-39 (dead or fabricated URLs never shown as sources), UI-32 (parallel route slots have defaults), and the re-test rows for entity resolution, Unicode names and safe rendering.
</bug_guards>

<objective>
A founder opening an account sees, in one calm page, why this company needs them now, who exactly to contact and why, and the source behind every fact, with every address verified before it can be used.
</objective>

<scope>
In:
- Migrations (D380): events (append-only learning log with the LEARNING §1 fields: workspace_id, type (the LEARNING §1 events plus `evidence_wrong` for CARD.wrong), account_id, person_id, segment_id, stage, variant_id, prompt_version, config_version, actor_kind, actor_id, subject, payload, source, version, at; a trigger rejects every UPDATE and DELETE except the one BP-23 erasure path: `erase_person()` sets a transaction-local flag and may then only null person_id (BP-06 creates it as a tested stub so BP-23 needs no change to a locked test; a plain `UPDATE events SET person_id = null` is rejected); BP-19 builds filters and stats on top), proof_items (BP-18 adds the capture UI), account_hypotheses (no earlier prompt creates it); people.email_status gains `founder_confirmed` (counts as valid for queueing) plus email_verified_via (published_source / gmail_history / founder), email_checked_at and email_confirmed_by; constraints and upgrade fixtures.
- Account state machine (D380, DATA_MODEL §4): add to BP-05a's account trigger the guard for queued → awaiting_owner (sourced Why them and Why now, every contact's email valid or founder_confirmed, and no expired criterion left un-re-tiered), with a test; BP-05a rejects that transition until this guard exists, and BP-07 adds its ready-sequence part.
- Routing (D380, UI-32): the static export can't pre-render runtime ids or use intercepting routes, so the account page is one fixed route, `/accounts/view?id=…` (search param read inside a Suspense boundary); BP-05b's LIST.row opens it; any preview is in-page state, not a route.
- Account page (F-S2-04): header lines Why now / Why them / Best person, each linked to its evidence card; timeline; per-person data lineage (every source and, from BP-12b on, every message sent); stale reasons greyed and excluded from drafts. One draft-input query (BP-07 reads only this) excludes stale cards, cards flagged Wrong and sources with injection_suspected (D161).
- Evidence card (F-S2-06): claim, source snippet (the verified quote), date and age, "Source no longer available" when the source's latest re-check outcome is not_found or blocked (D159; the browser can't fetch the page itself), update trail, "Wrong" flag (writes a learning event row for BP-19), first-person gap notes; disconfirming evidence shown where present (pre-seed "What argues against").
- Evidence strength (F-S2-07): Strong (2+ independent sources) / Some (1) / None, computed from source count, with what to do at each; never a number.
- Agent 5 (Hypothesis + Why writer, F-S2-22): one-sentence hypothesis, Why them / Why now / Why you (pre-seed: What you'd build together + What argues against), each row citing cards; proof only within its permission level; the "All 10 criteria" drawer lists every criterion as met (with source), not met (with source) or unknown. The code gate from AGENTS §0 rule 8 keeps accounts without sourced Why them and Why now out of review.
- Agent 6 (contact finder, F-S2-05 Must part): 1–3 best contacts per stage rules (pre-seed problem owner + daily user; seed champion + economic buyer; Series A+ 3–5 across 2+ functions), each with a role reason and a source card ≤6 months old; buying-group roles found and missing recorded for the BP-25 view.
- Email verification (F-S2-09), in-house at $0 (D118) behind a verification adapter: syntax check; the domain has mail servers (MX through the BP-03e DNS-over-HTTPS helper); disposable-domain list bundled with the app; role addresses (info@, sales@) flagged. Status valid only when those pass AND the exact address is published on a logged public source or appears in the founder's own Gmail history; "founder confirms" lets the Owner vouch for an address (audit row) and counts as valid; everything else is unverified and cannot be queued; bounces later mark addresses invalid forever (BP-13). A deterministic fake for tests.
- Region field per person from a sourced fact or the founder (D108); unknown stays unknown and is asked later at send time (GC-F3).
Out (do NOT do): drafts (BP-07); the review deck (BP-08); buying-group view (BP-25); founder CRM import (BP-25); paid enrichment (BP-30).
Be ambitious inside the scope: people who changed jobs, shared inboxes (info@, sales@), companies with no team page, sources that disappear, and proof with "anonymized" permission.
</scope>

<steps>
1. Spike (BR-11, D380): with a recorded web fetch of a domain that redirects to another registrable domain, check whether the result's `url` is the final URL (Anthropic's docs only say "the URL that was fetched"). Record the answer as a D#; if it is not final, WEB-33 uses the fallback in its register row (acquisition wording or search results pointing elsewhere). Then tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-06` row as failing tests; commit and tag `bp-06-tests-first`. → Gate: all fail for the right reason.
2. Account page layout, header lines, timeline, lineage panel. → Gate: every header line links to a card.
3. Evidence cards, strength words, Wrong flag, gap notes, stale greying. → Gate: stale cards excluded from the draft-input query.
4. Agent 5 Why writer with permission-limited proof and the review gate. → Gate: no account without sourced Why them and Why now can be marked ready.
5. Agent 6 contact finder by stage. → Gate: each contact has a role reason and a non-LinkedIn source ≤6 months old.
6. Verification adapter (syntax, MX, disposable list, published-source or own-history check, founder confirms), fake, status rules. → Gate: unverified and invalid addresses cannot be queued.
7. States, reflow, axe, keyboard. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ACCT.header.link | Why now / Why them / Best person links | Owner | Account researched | Clicks one | Scrolls to and highlights that evidence card | None | Missing: gap note instead of a link |
| ACCT.criteria | "All 10 criteria" disclosure | Owner | Account shown | Expands | Each criterion met / not met / unknown with source and date | None | – |
| CARD.source | Source link on a card | Owner | Card shown | Opens it | Opens the page in a new tab (noopener) | None | Dead link: shown as "Source no longer available" and the criterion is already unknown |
| CARD.wrong | "Wrong" flag | Owner | Card shown | Flags it, optional note | Card marked; criterion becomes unknown; status line announces it; Undo | Learning event row; criterion_checks updated; re-tier; audit row | – |
| ACCT.lineage | "Where this came from" panel per person | Owner | Person shown | Opens it | Every source used and every message sent (empty until BP-12b) | None | Empty: "No messages yet" |
| PERSON.email.verify | "Verify again" on a person's email | Owner | Status unverified | Presses it | Status updates | email_status updated; audit row | Provider down: plain message; status unchanged |
| PERSON.region.set | Region field (US / UK / EU / Canada / Other) | Owner | Region unknown | Picks one | Saved; status line | people.region; audit row | – |
| PERSON.find_more | "Find another contact" | Owner | Contacts shown | Presses it | New contact appears or "No one else found, with sources checked" | Run row; people row | Over the cost cap: refused with the reason |
| PERSON.email.confirm | "I confirm this address" | Owner | Status unverified | Confirms | Status "Confirmed by you" | email_status founder_confirmed; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a researched account When the page opens Then Why now, Why them and Best person each link to a card whose source URL resolves and whose quote is on the page (F-S2-04, F-S2-06).
- Given a card past its age limit Then it is greyed on the page and never appears in the draft-input query (F-S2-04, AI-41).
- Given a fact that couldn't be confirmed Then the page says "We couldn't confirm …", never "N/A" (F-S2-06).
- Given a card with 2 independent sources Then "Strong"; 1 source "Some"; none "None"; no number is shown (F-S2-07).
- Given a user flags a card "Wrong" Then a learning event row is written, the criterion becomes unknown and the account is re-tiered (F-S2-06).
- Given an account without a sourced Why them or Why now When marked ready for review Then it is refused and stays at tier B or C with the gap shown (F-S2-22).
- Given a pre-seed account Then the third row reads "What you'd build together" and a "What argues against" row is present; no proof claim appears (F-S2-22).
- Given a proof item with "anonymized" permission When the Why you row is written Then the customer is not named (F-S2-22).
- Given each stage Then the contact finder returns its stage's roles, each with a role reason and a non-LinkedIn source no older than 6 months (F-S2-05).
- Given an address the verification adapter marks risky or unknown Then it is unverified and cannot be queued; only valid or founder-confirmed addresses can (F-S2-09).
- Given two people named Jane Lee at different companies, or a former employee When contacts are found Then they are never merged or attributed to the wrong account (AI-43).
- Given a domain that now redirects to an acquirer, or a parked domain Then the account is flagged and not researched as the original company (WEB-33, WEB-34).
- Given a person with 2 sources used When the "Where this came from" panel opens Then it lists both sources with dates and links, and "No messages yet"; once BP-12b sends, the sent message appears there too (F-S2-04, ACCT.lineage; re-tested in BP-12b).
- Given an attempt to update or delete an events row as any role Then it is denied (LEARNING §1); Given a plain `UPDATE events SET person_id = null` without erase_person()'s flag Then it is rejected; Given `erase_person()` Then only that person's person_id becomes null and every other field is unchanged (DATA_MODEL §8).
- Given `/accounts/view?id=X` opened directly or refreshed Then account X renders, and `pnpm build` exports with no dynamic or intercepting route (UI-32).
- Given an address with valid syntax and MX that is published on a logged public page Then it is valid; Given the same address not published anywhere and not in the founder's Gmail history Then it is unverified and cannot be queued (F-S2-09).
- Given a disposable domain, a domain with no MX, or bad syntax Then the address is invalid and cannot be queued (F-S2-09).
- Given the Owner presses "I confirm this address" Then it can be queued and the audit row names who vouched (F-S2-09).
- Given the DNS lookup fails Then the status stays unverified with "Couldn't check right now", never valid (BR-10).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-06-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-06 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 19/19 — pasted output.
- Bug-register rows for BP-06 (home + also) with a passing test: 100% — `bugs_for.py BP-06 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-06-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
