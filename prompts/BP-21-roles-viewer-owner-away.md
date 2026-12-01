# BP-21: Roles, role-aware actions, Viewer home, ownership, Owner away, approval audit export
Serves: R1, R12, R23, R29 | Decisions: D79, D80, D81, D84, D99, D115 | Phase: P6 | Depends on: BP-12b (passing in docs/BUILD_LOG.md); run after BP-20 in prompt order
Recommended effort: high
Status: approved (M71), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every cell of the permissions matrix is enforced by the server and the database; hiding or greying a button is never the protection. No role but the Owner can approve a send; send approval is never delegable.
- Viewers never see draft or reply bodies unless the Owner turns redaction off, and never reach a write action.
- When the Owner is away, sequences pause; nothing ages into a burst when they return.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/PERMISSIONS.md (all sections, the matrix and "Test rule" with its 3 invariant tests)
- docs/design/SCREENS_SPEC.md §0 Roles, §7 Role variants (Admin/Member, Owner away, Viewer home, workspace switcher)
- docs/spec/DATA_MODEL.md §3a (memberships, owner_delegations, owner_away), §6 RLS per role, §7 Audit log (CSV export)
- docs/spec/GUARDRAILS_CODE.md GC-A10; docs/design/FEATURES.md rows F-S8-01, 02, 05, 06, 07a, 15a, 17, 18
Feature IDs covered: F-S8-01, F-S8-02, F-S8-05, F-S8-06, F-S8-07a, F-S8-15a, F-S8-17, F-S8-18. Guardrail IDs enforced: GC-A10.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-21`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-50, UI-09, UI-49 (the UI and the API agree in both directions for every role and action), DB-07, DB-83, SEC-42 (a removed member or changed role loses access at once, not at token expiry), DB-19 (column-level leaks to Viewers), DB-23 (policy combinations never widen access), DB-81 (exactly one Owner seat counting pending seats correctly), DB-65 (expiry intervals consistent), SEC-43 re-test (low-privilege users can't trigger costly jobs), CC-22 re-test (one permissions map, no copy-paste checks).
</bug_guards>

<objective>
Teams and stakeholders can work in a workspace safely: everyone sees and does exactly what their role allows, the founder stays the only approver of sends, and nothing slips out while they're away.
</objective>

<scope>
In:
- Roles (F-S8-01): invite Admin, Member and Viewer from Settings → People; one API test per matrix cell plus the 3 invariant tests; role change and removal cut access immediately (session revocation).
- Workspace switcher behaviour (F-S8-02) for people in several workspaces: name, role badge in words, keyboard shortcut; title and data switch.
- Role-aware actions everywhere (F-S8-17), completing BP-09's Send to {Owner}: Waiting for {Owner} group with age and one nudge a day, Returned items with the Owner's note, "Prepared by {name}" with a diff, items edited by others held from bulk.
- Viewer home and mode (F-S8-18, F-S8-05): View-only Today (banner, glance, deals needing attention, Last week, account reasoning), read-only pipeline, meetings and lessons, bodies hidden per the Owner's redaction setting, kits only with "Can read meeting kits", optional weekly digest.
- Account ownership (F-S8-07a): assign an owner, filter by owner; "own" permissions use it.
- Owner away (F-S8-15a): away dates, or no reviews for 3 working days detected; sequences pause; banner for others "Sending paused while {Owner} is away until {date}"; digest shows the oldest proposal's age.
- Delegation (GC-A10): Owner can delegate Keep/Undo, proposals and Unverified acknowledgement to an Admin per workspace, logged; send approval never.
- Approval audit log view and CSV export (F-S8-06), safe for Google Sheets.
Out (do NOT do): agency workspaces, sign-off links and cross-client lists (BP-22); ownership hand-off and Owner recovery (BP-29).
Be ambitious inside the scope: a member removed mid-session, a role changed while a form is open, an Owner away across a weekend and a Viewer with redaction off.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers), one test per PERMISSIONS cell and the 3 invariants, and `bugs_for.py BP-21` rows; commit and tag `bp-21-tests-first`. → Gate: all fail for the right reason.
2. Invites for Admin, Member, Viewer; role changes and removal with immediate revocation. → Gate: removed member's next request fails.
3. Role-aware actions and Owner views. → Gate: F-S8-17 passes.
4. Viewer home, redaction and kit access. → Gate: F-S8-05 and F-S8-18 pass.
5. Ownership and filters. → Gate: F-S8-07a passes.
6. Owner away and delegation. → Gate: F-S8-15a and GC-A10 pass.
7. Audit view and export; switcher. → Gate: F-S8-06 and F-S8-02 pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| PEOPLE.invite | "Invite" (email + role: Admin, Member, Viewer) | Owner, Admin | Settings → People | Sends an invite | Listed as Pending | Pending membership; invite email; audit row | Existing member: says so; Admin cannot invite an Owner |
| PEOPLE.role | Role change | Owner; Admin for non-Owner rows | Member listed | Changes the role | New role shown | memberships.role; sessions refreshed; audit row | Owner row: not editable by Admin |
| PEOPLE.remove | "Remove" | Owner; Admin for non-Owner rows | Member listed | Confirms | Removed; Undo | status removed; sessions revoked; audit row | Owner: never removable here |
| PEOPLE.delegate | Delegation switches (Keep/Undo, proposals, Unverified acknowledgement) | Owner | Admin listed | Turns one on | Shown on the Admin row | owner_delegations; audit row | No "approve sends" option exists |
| PEOPLE.kits | "Can read meeting kits" | Owner | Viewer listed | Turns it on | Viewer sees kits | memberships.can_read_kits; audit row | – |
| WS.redaction | "Hide draft and reply text from Viewers" | Owner | Settings → Workspace | Turns it off or on | Saved | workspaces.viewer_redaction; audit row | Admin: read-only |
| AWAY.set | "I'm away" dates | Owner | Settings or Today | Sets dates | Banner for others; sequences paused | owner_away; audit row | End before start: refused |
| ACCT.owner | Account owner picker | Owner, Admin | Account page | Picks a person | Owner shown; filters update | accounts.owner_user_id; audit row | – |
| AUDIT.export | "Export audit log (CSV)" | Owner, Admin | Settings → Audit | Exports | File downloads | Export logged | Cells starting with = + - @ neutralized |
| SWITCH.ws | Workspace switcher | Users in 2+ workspaces | Switcher open | Picks a workspace | Title, badge and data switch | last_used_at | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given every cell of the permissions matrix Then allowed cells succeed and "–" cells return 403, with the UI hidden (Viewer) or greyed with a reason (others); "own" cells succeed only on owned items (F-S8-01).
- Given the invariants Then no role but the Owner can approve a send; no send while the Owner seat is pending; no Viewer write endpoint exists (F-S8-01, F-S8-05).
- Given a delegated Admin When they approve a send Then 403; When they press Keep Then it works and is logged (GC-A10).
- Given a Member's proposal Then it shows waiting or returned state with age, the Owner sees "Prepared by {name}" with a diff, and it is held from bulk (F-S8-17).
- Given a Viewer Then they see reasons but no draft or reply body while redaction is on, and kits only if allowed (F-S8-18, F-S8-05).
- Given away dates, or no reviews for 3 working days Then sequences pause and nothing sends until the Owner returns; the digest shows the oldest proposal's age (F-S8-15a).
- Given a removed member with an open session When they act Then the request fails at once (DB-83, SEC-42).
- Given every send Then it has an audit row, and the CSV export opens cleanly in Google Sheets (F-S8-06).
- Given a Member Then "own" permissions follow the assigned account owner (F-S8-07a).
- Given the workspace switcher Then it is keyboard reachable and the role is shown in words, not only color (F-S8-02).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-21-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-21 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 10/10 — pasted output.
- Bug-register rows for BP-21 (home + also) with a passing test: 100% — `bugs_for.py BP-21 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-21-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
