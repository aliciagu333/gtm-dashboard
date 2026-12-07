# BP-33: Shared workspaces 2: agency client workspaces, sign-off, client reports, cross-client list, compliance review, agency billing
Serves: R1, R9, R23, R25, R37 | Decisions: D79, D81, D99, D101, D117, D118 | Depends on: BP-32 (merged; builds on docs/spec/SHARED_WORKSPACES.md) | Recommended effort: high (isolation, sign-off and compliance gating are Tier 1; reports, cross-client list and billing are Tier 2)
Status: approved, lean rewrite (D200)

<objective>
An agency runs outbound for many clients from one login; each client's data stays its own, each client founder approves their own sends after signing off the plan, and the agency can review claims and bill each client, all at no cost.
</objective>

## Tier 1 rules this touches (verbatim)
- Spend zero dollars (R37): built on BP-32's shared-Drive design; no server, payment processor or paid service.
- Client workspaces are isolated: each is its own Drive folder and on-device database; only hashed opt-out suppression crosses workspaces, as hashes, never content.
- In an agency-managed workspace the client founder is the Owner and sends from their own Gmail on their own device; nothing sends while their seat is pending or before sign-off is logged; the agency Admin can never remove the Owner.
- Sign-off never approves sends, never approves on silence or a deadline, and records a decision only when the guest presses a button.
- Compliance review never replaces the Owner's approval; it can only add a check before it.

## Must work
1. Client workspace (D661): the agency is a small shared Drive folder holding only roster, invoice settings and invoices. The agency Admin creates a client workspace folder and hands it to the client founder (BP-32 hand-off or guided rebuild); a client who never accepts leaves it blocked "waiting for {name}". Client joins as pending Owner and connects their own Gmail. Lightweight Owner home: approvals, replies, kits, weekly report, full app one click away. One Drive folder and one database per client; per-client voice, lessons, do-not-contact, proof.
2. Sign-off (D660): `signoff_links` becomes `signoff_shares` (no token or password columns); `signoff_decisions` gains `recorded_by`. Owner or agency Admin shares a comment-free sign-off file with the guest's Google account, expiring via Drive `expirationTime`; a decision counts only when the file's `lastModifyingUser` is that guest and a strict schema passes (notes shown as text). Guest approves or rejects ICP, account sample and message angles with notes on the SCR-41 page; all logged; 30 days with revoke and extend. No Google account: the Owner records decisions, marked "recorded by {Owner}". The workspace cannot send before a logged sign-off.
3. Compliance review (D662, D117): optional per workspace; a member with the Owner-set `compliance_reviewer` flag checks claims before the Owner sees a draft; never approves sends; `approve_*` refuses while review is on and the draft's current content hash has no "Claims OK"; an edit voids the decision.
4. Hide chosen reply categories from the client's Owner home and weekly report only (never the reply inbox); opt-out, unsubscribe and bounce categories cannot be hidden (D662).
5. Per-client weekly report (same rules as Last week). Cross-client "needs attention" list (counts only) read from one small `attention` counts file per client folder with one Drive listing call; a device opens one workspace database at a time.
6. Billing (D663, Tier 2): monthly usage statement per client (sends, runs, meetings; AI cost shown as information, "paid with your own key, not billed"); downloadable invoice total from the agency's own fee lines only, numbered `{YYYYMM}-{client}-{n}` with revisions; a disputed line keeps its original amount in an append-only adjustment; PDF via the browser's print stylesheet; CSV via the shared safe writer; no payment processing.


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- AGENCY.client.new, SIGNOFF.create / .revoke / .extend, SIGNOFF.decide (wrong account: "shared with another address"; expired: ask the agency), AGENCY.hide, COMPLY.toggle, COMPLY.review (reviewer has no Approve button; other op kinds rejected). ATTN.open, REPORT.open, BILL.statement are Tier 2.

<acceptance_tests>
- Given a user of client workspace X Then nothing from client Y is in X's database or Drive folder except suppression hashes (F-S8-03). [Tier 1]
- Given an agency-managed workspace with the Owner pending or sign-off missing Then nothing can send; given the agency Admin trying to remove the Owner Then refused (F-S8-04, GC-A7). [Tier 1]
- Given the sign-off page opened without pressing a button Then nothing changes; an expired or revoked share is refused; no response by any deadline approves nothing (F-S8-13). [Tier 1]
- Given all sign-off items approved Then sending can start once other checks pass; sign-off never approves a send itself. [Tier 1]
- Given a decision written by a Google account other than the invited guest, or after expiry Then it is ignored and logged (D660). [Tier 1]
- Given compliance review on Then every draft passes the reviewer before the Owner sees it and the reviewer can never approve a send; an edit after "Claims OK" refuses approval until re-reviewed (F-S8-09, GC-A1, D662). [Tier 1]
- Given a Member without the `compliance_reviewer` flag Then "Claims OK" / "Needs change" are hidden and their review ops rejected; the flag set by the Owner makes them appear; an Admin trying to set it is refused (D117). [Tier 1]
- Given hidden categories Then they are absent from the client's view, and opt-out/unsubscribe/bounce cannot be hidden (F-S5-09). [Tier 1]
- Given 3 client workspaces Then there is one weekly report per workspace with only its own data (F-S8-10).
- Given the cross-client list Then it shows counts only for workspaces the Admin can open, loaded from counts files, never opening more than one workspace database at a time (F-S8-16, D661).
- Given a month of agency activity Then each client gets one usage statement matching the client's own meter and an invoice built only from the agency's fee lines, with no payment step (F-S9-07, R37).
</acceptance_tests>

## Out of scope
Payment collection or any processor; anything that weakens an existing guardrail. Rare cases (30 real workspaces memory profile, guest with a different Google account than the shared one beyond the ignored-decision test, guest rejecting after partial approval, agency member removed from one client, disputed usage line edge cases) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-33` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-33`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D660-D669). Log to docs/build-log/BP-33.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
