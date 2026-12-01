# BP-31: Later features 2: compliance review step, SSO and data residency, own verified Google app, agency billing
Serves: R9, R23, R36 | Decisions: D81, D109, D110, D112, D113, D115, D117 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-30 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Compliance review never replaces the Owner's approval; it can only add a check before it.
- Switching to our own verified Google app needs no founder action beyond one re-consent and never interrupts sending safety; payments use the processor's test mode during the build (live payment details are entered only by Alicia).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/FEATURES.md rows F-S8-09, F-S8-11, F-S9-06, F-S9-07 ("test set at promotion": the tests below are that set, R36)
- docs/DECISIONS.md D109 (mail provider now, own verification later); Google OAuth verification and CASA guidance (current); the hosting, SSO and billing tools in D113 (docs/spec/TOOL_CHOICES.md rows 6, 9, 10)
Feature IDs covered: F-S8-09, F-S8-11, F-S9-06, F-S9-07. Guardrail IDs enforced: none (re-tests GC-A1, GC-G4, BR-6).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-31`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, row security and isolation test, action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Regulated and larger customers get a compliance check, single sign-on and their data kept in their region; the product owns its Google verification; and agencies can bill each client.
</objective>

<scope>
In:
- Compliance review step (F-S8-09): optional per workspace; a member with the `compliance_reviewer` capability flag (D117: a flag on an Admin or Member membership, not a new role; set only by the Owner; PERMISSIONS row "Compliance review") checks factual claims on drafts before the Owner sees them; decisions logged; never approves sends.
- SSO (F-S8-11): SAML sign-in per workspace domain through Supabase Auth SAML (D113, TOOL_CHOICES row 9; OIDC and Single Logout not offered); enforced sign-in for that domain; break-glass Owner access logged.
- Data residency (F-S8-11): an EU-hosted project option; workspaces pinned to a region; no cross-region copies (traces and backups included).
- Own verified Google app (F-S9-06): verification materials (privacy policy, scope justification, demo video script), the CASA assessment as a human task for Alicia, and the adapter switch with one re-consent per founder; rollback to the provider if the switch fails.
- Agency billing per client (F-S9-07): per-client usage statements (sends, research runs, cost) and invoices through Stripe in test mode (D113); live setup is a human task.
Out (do NOT do): entering real payment details; anything that weakens an existing guardrail.
Be ambitious inside the scope: an SSO outage, a founder who refuses re-consent, an EU workspace that tries to use a US-only tool, and a client disputing a usage line.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-31` row; commit and tag `bp-31-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** Stripe test-mode account and keys (click-by-click guide; keys into secret settings, never chat). → Gate: a test invoice is created on staging.
3. **Human task (Alicia):** turn on SAML SSO on the Supabase Pro project and register a test identity provider (guide). → Gate: a test domain signs in through SSO on staging.
4. **Human task (Alicia):** create the EU-region Supabase project for EU workspaces (guide). → Gate: CI reaches it; no data copied from the US project.
5. Compliance review step. → Gate: it never approves a send.
6. SSO with break-glass. → Gate: enforced for the domain; break-glass logged.
7. Region pinning and EU project. → Gate: no cross-region data in any store.
8. Own Google app switch with re-consent and rollback. → Gate: switch works on staging.
9. **Human task (Alicia):** submit Google verification and book the CASA assessment with the materials from step 8 (guide). → Gate: submission confirmation logged in BUILD_LOG (approval can take weeks; the provider path keeps working meanwhile).
10. Agency usage statements and test-mode invoices. → Gate: one statement per client, matching the cost ledger.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| COMPLY.toggle | "Require compliance review" | Owner | Settings → Workspace | Turns it on | Saved | Setting; audit row | – |
| COMPLY.review | "Claims OK" / "Needs change" on a draft | Admin or Member with the compliance_reviewer flag (D117) | Draft waiting | Decides with a note | Draft moves to the Owner or back | Review row; audit row | Reviewer has no Approve button |
| SSO.setup | SSO configuration | Owner | Settings → Sign-in | Saves and tests | "SSO working" or the error | Config; audit row | Test fails: not enforced |
| REGION.pick | Data region at workspace creation | Owner | New workspace | Picks US or EU | Workspace created in that region | Region pinned | Change later: not allowed (export/import instead) |
| GAPP.reconsent | "Reconnect with our verified app" | Owner | Switch announced | Completes consent | "Connected" | Grant replaced; audit row | Declined: stays on the provider until a deadline, then sends pause with notice |
| BILL.statement | Client usage statement | Agency Admin, client Owner | Month ended | Opens it | Lines for sends, runs, cost | None | Disputed line: "Flag this line" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given compliance review on Then every draft passes the reviewer before the Owner sees it, and the reviewer can never approve a send (F-S8-09, GC-A1).
- Given SSO enforced for a domain Then members from it can only sign in through SSO, and break-glass access is logged (F-S8-11).
- Given an EU workspace Then its data, traces and backups stay in the EU region (F-S8-11).
- Given the switch to our own verified Google app Then each founder re-consents once, sending safety holds throughout, and a failed switch rolls back to the provider (F-S9-06).
- Given a month of agency activity Then each client gets a usage statement matching the cost ledger, invoiced in test mode (F-S9-07).
- Given a Member without the compliance_reviewer flag Then "Claims OK" / "Needs change" are hidden and the API returns 403; Given the flag set by the Owner Then they appear; Given an Admin trying to set the flag Then 403 (D117).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-31-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-31 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 6/6 — pasted output.
- Bug-register rows for BP-31 (home + also) with a passing test: 100% — `bugs_for.py BP-31 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-31-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
