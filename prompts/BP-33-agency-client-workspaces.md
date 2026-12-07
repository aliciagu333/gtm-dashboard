# BP-33: Shared workspaces 2: agency client workspaces, sign-off, client reports, cross-client list, compliance review, agency billing
Serves: R1, R9, R23, R25, R37 | Decisions: D79, D81, D99, D101, D117, D118 | Phase: P6 (P6d) | Depends on: BP-32 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Spend zero dollars (R37): built on BP-32's shared-Drive design only; no server, payment processor or paid service.
- Client workspaces are isolated: each is its own Drive folder and its own on-device database; only hashed opt-out suppression crosses workspaces, as a set of hashes, never content.
- In an agency-managed workspace the client founder is the Owner and sends from their own Gmail on their own device; nothing sends while their seat is pending or before sign-off is logged; the agency Admin can never remove the Owner.
- Sign-off never approves sends, never approves on silence or a deadline, and records a decision only when the guest presses a button.
- Compliance review never replaces the Owner's approval; it can only add a check before it.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/SHARED_WORKSPACES.md and its D# from BP-32 (the design this prompt builds on)
- docs/design/PERMISSIONS.md "Agency client workspaces" (items 1–5) and the "Compliance review" row
- docs/spec/DATA_MODEL.md §3a (agencies, agency_members, signoff_decisions), §9 Multi-workspace and agency isolation
- docs/design/IA.md SCR-36 (lightweight Owner home) and SCR-41 (sign-off page); docs/design/SCREENS_SPEC.md §6 (agency email), §7 (switcher)
- docs/design/FEATURES.md rows F-S5-09, F-S8-03, F-S8-04, F-S8-09, F-S8-10, F-S8-13, F-S8-16, F-S9-07 (F-S8-09 and F-S9-07: "test set at promotion", R36)
Pre-flight D660–D663 (this prompt's plan fixes). Feature IDs covered: F-S5-09, F-S8-03, F-S8-04, F-S8-09, F-S8-10, F-S8-13, F-S8-16, F-S9-07. Guardrail IDs enforced: none (re-tests GC-A1, GC-A7).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-33`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-26 (the current workspace is never taken from a URL alone; the opened Drive folder and membership decide), SEC-01 re-test (no data from another client workspace in any table), EM-34 re-test (replies routed to the right client), DB-100 re-test (exports never include other clients). The rows written for the retired server design are re-scoped by D650 and D662 (the open workspace is the opened Drive folder plus a valid role certificate; no token carries a workspace list; sign-off and invite pages are safe to open); write the tests to those, not to the row text.
</bug_guards>

<objective>
An agency can run outbound for many clients from one login, each client's data stays its own, every client founder approves their own sends after signing off the plan, and agencies can review claims and bill each client — all at no cost.
</objective>

<scope>
In:
- Agency client workspaces (F-S8-04, D661): the agency is itself a small shared Drive folder (BP-32's design) holding only the roster, invoice settings and invoices, never client data; the agency Admin creates a client workspace (a Drive folder they then hand to the client founder with BP-32's hand-off, or its guided-rebuild fallback if folders cannot be transferred, so the client owns it; a client who never accepts leaves it blocked with "waiting for {name}"), flagged agency-managed; the client founder joins as pending Owner and connects their own Gmail on their own device; lightweight Owner home (SCR-36): approvals, replies, kits, weekly report, full app one click away.
- Isolation (F-S8-03): one Drive folder and one on-device database per client; per-client voice, lessons, rubrics, do-not-contact and proof; an agency device's shared suppression hash set is the only thing that crosses.
- Sign-off (F-S8-13, D660): DATA_MODEL `signoff_links` becomes `signoff_shares` (no token or password columns) and `signoff_decisions` gains `recorded_by`; the Owner or agency Admin shares a sign-off file with a guest's Google account (comment-free, one decisions file they can write, expiring through Drive's `expirationTime`; a decision counts only when the file's `lastModifyingUser` is that guest and a strict schema passes, notes shown as text); the guest signs in on the SCR-41 page, approves or rejects ICP, account sample and message angles with notes; every decision logged; expiry 30 days with revoke and extend (Drive permission expiry or removal); the workspace can't send before a logged sign-off; no approval on silence. Guests without a Google account: the Owner records the guest's decisions with their own sign-in, marked "recorded by {Owner}".
- Per-client weekly report (F-S8-10): one per workspace, same content rules as Last week, built on the device that opens it.
- Cross-client "needs attention" list (F-S8-16) on the agency member's device: counts only (approvals waiting, replies, risks) per client workspace they can open, read from one small `attention` counts file per client folder (written by the client's Owner device and any device with that workspace open) with one Drive listing call; a device opens one workspace database at a time, so 30 clients never means 30 open databases (D661).
- Hide chosen reply categories from the client view (F-S5-09, D662): the lightweight Owner home and weekly report only, never the Owner's reply inbox; opt-out, unsubscribe and bounce categories cannot be hidden.
- Compliance review step (F-S8-09): optional per workspace; a member with the `compliance_reviewer` flag (D117: a flag on an Admin or Member membership, set only by the Owner) checks factual claims on drafts before the Owner sees them; decisions logged; never approves sends; `approve_*` refuses while the review is on and the draft's current content hash has no "Claims OK", and an edit voids the decision (D662).
- Agency billing per client (F-S9-07, D663): one monthly usage statement per client (sends, research runs, meetings, and the client's AI cost shown as information, "paid with your own key, not billed", because members use their own keys) and a downloadable invoice whose total comes only from the agency's own fee lines; numbered `{YYYYMM}-{client}-{n}` with revisions; a disputed line keeps its original amount in an append-only adjustment; PDF is the browser's Save as PDF from a print stylesheet (no new dependency) and CSV uses the shared safe writer; no payment processing in the product.
Out (do NOT do): payment collection, card entry or any payment processor; anything that weakens an existing guardrail.
Be ambitious inside the scope: 30 client workspaces (memory stays flat while switching), a client who never accepts, a guest signing in with a different Google account than the one the file was shared with, an expired sign-off share, a guest who rejects after a partial approval, an agency member removed from one client only, and a client disputing a usage line.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-33` row as failing tests; commit and tag `bp-33-tests-first`. → Gate: all fail for the right reason.
2. Agency org, client workspace creation and hand-off, pending Owner, lightweight Owner home. → Gate: F-S8-04 passes.
3. Isolation across 30 client workspaces. → Gate: F-S8-03 passes; only suppression hashes cross.
4. Sign-off share, page and decisions. → Gate: F-S8-13 passes; opening the page changes nothing.
5. Weekly client reports, cross-client list, hidden reply categories. → Gate: F-S8-10, F-S8-16 and F-S5-09 pass.
6. Compliance review. → Gate: it never approves a send.
7. Usage statements and invoices. → Gate: one statement per client, matching the cost meter.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| AGENCY.client.new | "New client workspace" (client name, founder email) | Agency Admin | Agency org | Creates it | Client workspace with "Nothing can send yet" blockers | Drive folder; workspace (agency_managed); pending Owner; invite; audit rows | Founder already an Owner elsewhere: still allowed, separate workspace |
| SIGNOFF.create | "Ask for sign-off" (guest email, items) | Agency Admin, Owner | Client workspace | Creates it | Shared; expiry date shown | Drive permission on the sign-off file; audit row | Guest has no Google account: "Record their decisions yourself" offered |
| SIGNOFF.revoke / .extend | "Revoke" / "Extend 30 days" | Agency Admin, Owner | Share active | Presses it | Status updates | Drive permission removed or extended; audit row | Expired: Extend offered |
| SIGNOFF.decide | Approve / Reject with notes (guest page) | Sign-off guest | Signed in with the shared account | Decides each item and submits | "Thank you" with what they decided | signoff_decisions; signoff_logged_at when all approved; audit rows | Wrong account: "This sign-off was shared with another address"; expired: "Ask {agency} for a new link" |
| ATTN.open | Cross-client row | Agency Admin | List shown | Opens a client | That client's workspace | None | Not a member of that client: not listed |
| REPORT.open | Weekly client report | Owner, Agency Admin | Report ready | Opens it | Report for that client only | None | – |
| AGENCY.hide | Hide reply categories from client view | Agency Admin, Owner | Agency workspace | Picks categories | Saved | Setting; audit row | – |
| COMPLY.toggle | "Require compliance review" | Owner | Settings → Workspace | Turns it on | Saved | Setting; audit row | – |
| COMPLY.review | "Claims OK" / "Needs change" on a draft | Admin or Member with the compliance_reviewer flag (D117) | Draft waiting | Decides with a note | Draft moves to the Owner or back | Review op; audit row | Reviewer has no Approve button; ops of other kinds rejected |
| BILL.statement | Client usage statement and "Download invoice" | Agency Admin, client Owner | Month ended | Opens it or downloads | Lines for sends, runs, cost | Download logged | Disputed line: "Flag this line" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a user of client workspace X Then nothing from client Y is in X's database or Drive folder, except suppression hashes (F-S8-03).
- Given an agency-managed workspace with the Owner pending or sign-off missing Then nothing can send; Given the agency Admin trying to remove the Owner Then it is refused (F-S8-04, GC-A7).
- Given the sign-off page opened without pressing a button Then nothing changes; Given an expired or revoked share Then access is refused; Given no response by any deadline Then nothing is approved (F-S8-13).
- Given all sign-off items approved Then sending can start once other checks pass; sign-off never approves a send itself (F-S8-13).
- Given 3 client workspaces Then there is one weekly report per workspace, each with only its own data (F-S8-10).
- Given the cross-client list Then it shows counts for every workspace the Admin can open and no content (F-S8-16).
- Given hidden categories Then they are absent from the client's view (F-S5-09).
- Given compliance review on Then every draft passes the reviewer before the Owner sees it, and the reviewer can never approve a send (F-S8-09, GC-A1).
- Given a Member without the compliance_reviewer flag Then "Claims OK" / "Needs change" are hidden and their review ops are rejected; Given the flag set by the Owner Then they appear; Given an Admin trying to set the flag Then refused (D117).
- Given a month of agency activity Then each client gets one usage statement whose counts match the client's own meter and a downloadable invoice built only from the agency's fee lines, with no payment step in the product (F-S9-07, R37, D663).
- Given a sign-off decision written by a Google account other than the invited guest, or after expiry, Then it is ignored and logged (F-S8-13, D660).
- Given 30 client workspaces Then the cross-client list loads from counts files only and never opens more than one workspace database at a time (F-S8-16, D661).
- Given compliance review on and a draft edited after "Claims OK" Then approval is refused until reviewed again (F-S8-09, D662).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-33-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-33 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 14/14 — pasted output.
- Bug-register rows for BP-33 (home + also) with a passing test: 100% — `bugs_for.py BP-33 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-33-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
