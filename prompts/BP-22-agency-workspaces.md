# BP-22: Agency client workspaces, isolation, external sign-off, client reports, cross-client list
Serves: R1, R23, R25 | Decisions: D79, D81, D99, D101, D109 | Phase: P6 | Depends on: BP-21 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M71) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Client workspaces are isolated: only opt-out suppression and mailbox caps cross workspaces, through functions that return booleans or counts — never content.
- In an agency-managed workspace the client founder is the Owner; nothing sends while their seat is pending or before sign-off is logged; the agency Admin can never remove the Owner.
- Sign-off links never approve sends, never approve on silence or a deadline, and act only on a button press (never on a link visit).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/PERMISSIONS.md "Agency client workspaces" (items 1–5)
- docs/spec/DATA_MODEL.md §3a (agencies, agency_members, signoff_links, signoff_decisions), §9 Multi-workspace and agency isolation (agency_attention())
- docs/design/IA.md SCR-36 (lightweight Owner home) and SCR-41 (sign-off page) for screen content; docs/design/SCREENS_SPEC.md §6 (agency email), §7 (switcher)
- docs/design/FEATURES.md rows F-S8-03, F-S8-04, F-S8-10, F-S8-13, F-S8-16
Feature IDs covered: F-S8-03, F-S8-04, F-S8-10, F-S8-13, F-S8-16. Guardrail IDs enforced: none (re-tests GC-A7).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-22`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-26 (the current workspace is never taken from a client header or URL alone; membership is checked), DB-85 (agency users in many workspaces don't overflow cookie size), UI-20 (origin checks work behind custom domains), SEC-01 re-test (no cross-workspace read in any table), SEC-14 and SEC-15 re-tests (sign-off acts only on POST, tokens signed, rate-limited), EM-34 re-test (replies routed to the right client), DB-100 re-test (exports never include other clients).
</bug_guards>

<objective>
An agency can run outbound for many clients from one login, each client's data stays its own, and every client founder approves their own sends after signing off the plan.
</objective>

<scope>
In:
- Agency org and client workspace creation by the agency (Admin), flagged agency-managed (F-S8-04); the client founder invited as pending Owner; the client connects their own inbox through a connect link (D109); lightweight Owner home (SCR-36): approvals, replies, kits, weekly report, full app one click away.
- Isolation (F-S8-03): the BP-01a isolation generator run across many client workspaces; per-client voice, lessons, rubrics, do-not-contact and proof.
- External sign-off (F-S8-13): password-protected link with 30-day expiry, revoke and extend; the guest approves or rejects ICP, account sample and message angles with notes on the SCR-41 page; every decision logged; the workspace can't send before a logged sign-off; no approval on silence.
- Per-client weekly report (F-S8-10): one per workspace, same content rules as Last week.
- Cross-client "needs attention" list (F-S8-16) through agency_attention(): counts only (approvals waiting, replies, risks) per client.
Out (do NOT do): agency billing (BP-31); hiding reply categories from client view (BP-26).
Be ambitious inside the scope: 30 client workspaces, a client who never accepts, an expired sign-off link, a guest who rejects after a partial approval, and an agency member removed from one client only.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-22` row as failing tests; commit and tag `bp-22-tests-first`. → Gate: all fail for the right reason.
2. Agency org, client workspace creation, pending Owner, connect link, lightweight Owner home. → Gate: F-S8-04 passes.
3. Isolation across 30 client workspaces. → Gate: F-S8-03 passes; only opt-out suppression crosses.
4. Sign-off links and page. → Gate: F-S8-13 passes; GET changes nothing.
5. Weekly client reports. → Gate: one per workspace, no content from others.
6. Cross-client list. → Gate: counts only.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| AGENCY.client.new | "New client workspace" (client name, founder email) | Agency Admin | Agency org | Creates it | Client workspace with "Nothing can send yet" blockers | Workspace (agency_managed); pending Owner; invite; audit rows | Founder email already an Owner elsewhere: still allowed, separate seat |
| SIGNOFF.create | "Create sign-off link" (password, items) | Agency Admin, Owner | Client workspace | Creates it | Link and password shown once; expiry date | signoff_links row (hashes only); audit row | – |
| SIGNOFF.revoke / .extend | "Revoke" / "Extend 30 days" | Agency Admin, Owner | Link active | Presses it | Status updates | signoff_links updated; audit row | Expired: Extend offered |
| SIGNOFF.decide | Approve / Reject with notes (guest page) | Sign-off guest | Correct password | Decides each item and submits | "Thank you" with what they decided | signoff_decisions rows; workspace signoff_logged_at when all approved; audit rows | Wrong password: generic error, rate-limited; expired: "Ask {agency} for a new link" |
| ATTN.open | Cross-client row | Agency Admin | List shown | Opens a client | That client's workspace | None | Not a member of that client: not listed |
| REPORT.open | Weekly client report | Owner, Agency Admin | Report ready | Opens it | Report for that client only | None | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a user of client workspace X Then every table returns nothing from client Y, except opt-out suppression (F-S8-03).
- Given an agency-managed workspace with the Owner pending or sign-off missing Then nothing can send; Given the agency Admin trying to remove the Owner Then it is refused (F-S8-04, GC-A7).
- Given a sign-off link When opened by a scanner (GET) Then nothing changes; Given an expired link Then access is refused; Given no response by any deadline Then nothing is approved (F-S8-13).
- Given all sign-off items approved Then sending can start once other checks pass; sign-off never approves a send itself (F-S8-13).
- Given 3 client workspaces Then there is one weekly report per workspace, each with only its own data (F-S8-10).
- Given the cross-client list Then it shows counts for every workspace the Admin belongs to and no content (F-S8-16).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-22-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-22 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-22 (home + also) with a passing test: 100% — `bugs_for.py BP-22 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-22-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
