# BP-32: Shared workspaces 1: sync design spike, roles, Viewer, ownership, Owner away, audit export, team extras
Serves: R1, R12, R23, R29, R37 | Decisions: D79, D80, D81, D84, D99, D115, D118 | Phase: P6 (P6d) | Depends on: BP-31 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Spend zero dollars (R37): sharing is built only on the free Google Drive API and Google sign-in; no server, database host or paid sync service.
- Step 2 is a design spike with a hard gate: if the shared-Drive design cannot meet the gate, stop, record a D# and ask Alicia before building anything else in this prompt.
- No role but the Owner can approve a send, and every send leaves only from the Owner's device and Gmail; send approval is never delegable. Approvals, sends, suppression changes and settings written by anyone else are rejected by every device's merge, not just hidden in the screen.
- Viewers and removed members are limited by Google Drive's own sharing (read-only, or no access), not by the app hiding buttons; data already copied to someone's device cannot be recalled, and the invite screen says so plainly.
- When the Owner is away, sequences pause; nothing ages into a burst when they return.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/PERMISSIONS.md (all sections, the matrix and "Test rule" with its 3 invariant tests)
- docs/design/SCREENS_SPEC.md §0 Roles, §7 Role variants (Admin/Member, Owner away, Viewer home, workspace switcher)
- docs/spec/DATA_MODEL.md §3a (memberships, owner_delegations, owner_away), §6 permission rules, §7 Audit log (CSV export)
- docs/spec/GUARDRAILS_CODE.md GC-A10; docs/design/FEATURES.md rows F-S1-02, F-S3-11, F-S8-01, 02, 05, 06, 07a, 07b, 12, 14, 15a, 15b, 17, 18
- Google Drive API: drive.file scope, Google Picker, permissions (reader / writer), changes.list; their current free quotas
Pre-flight D650–D653 (this prompt's plan fixes). Feature IDs covered: F-S1-02, F-S3-11, F-S8-01, F-S8-02, F-S8-05, F-S8-06, F-S8-07a, F-S8-07b, F-S8-12, F-S8-14, F-S8-15a, F-S8-15b, F-S8-17, F-S8-18. Guardrail IDs enforced: GC-A10.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-32`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-91 (Back, refresh or double submit never creates a second pending Owner seat or invite; v1 tested only the workspace and profile, D167), UI-50, UI-09, UI-49 (the screen and the merge rules agree for every role and action), DB-07, DB-83, SEC-42 (a removed member or changed role loses access to new data at once), DB-19 (Viewers never receive draft or reply bodies while redaction is on), DB-23 (rules never combine to widen access), DB-81 (exactly one Owner, counting pending seats), DB-80, DB-65, SEC-43 re-test (members use their own AI key; they can't spend the Owner's), CC-22 re-test (one permissions map). The register rows written for the retired server design are already re-scoped by D650 (stale-token rows become role-certificate and Drive-revocation tests; RLS rows become one allow-list per operation); write the tests to D650, not to the row text.
</bug_guards>

<objective>
A founder can bring in teammates and stakeholders at no cost: everyone sees and does exactly what their role allows, the founder stays the only approver and sender, and nothing slips out while they're away.
</objective>

<scope>
In:
- Step-2 spike and design record (docs/spec/SHARED_WORKSPACES.md): the workspace becomes a folder in the Owner's Google Drive created by the app (drive.file), shared with members through Drive permissions and opened by them through Google Picker (Picker needs a browser API key: one key restricted to the site's addresses and the Picker API, `AIza` check narrowed to that one config file; the `drive.file` scope is requested only on first use of sharing; the tests-first commit adds exactly `https://apis.google.com` and `https://docs.google.com` to the CSP, SEC-50 and tooling/checks/site.mjs, scoped by lint to the sharing module, D652); each device appends signed operations to its own log file in that folder (no two devices write the same file); every device merges all logs into its on-device database with fixed rules (signatures, not file ownership, are the rule because a Drive writer can edit any file in the folder: the Owner's device key is pinned by each member on joining with its fingerprint shown to both people, every role is an Owner-signed certificate, every operation is signed by a certified device, and Drive's `lastModifyingUser` is a second check, D651; field-level last-writer-wins on a hybrid clock; suppression is a union and never shrinks; approvals, sends, suppression removals, settings and role changes accepted only from the Owner's device key; compliance and proposal ops only from members with that permission); changes picked up every 60 s while open; the Owner's device compacts logs into snapshots; Viewers get reader access to a redacted view file the Owner's device writes, never to the full logs; each member brings their own AI key.
- Setup question (F-S1-02): "Who approves sends? Me / Someone else" — someone else creates a pending Owner seat and an invite; nothing sends until that Owner signs in on their own device; invited people get a 3-step join (sign in, open the shared workspace, add their AI key); role sets the default home.
- Roles (F-S8-01): invite Admin, Member and Viewer from Settings → People (Drive writer for Admin and Member, reader on the view file for Viewer); one merge-rule test per matrix cell plus the 3 invariant tests; role change and removal change Drive access at once.
- Proposals (F-S3-11) and role-aware actions (F-S8-17), completing BP-09's Send to {Owner}: "Propose for approval", Waiting for {Owner} group with age and one nudge a day, Returned items with the Owner's note, "Prepared by {name}" with a diff, items edited by others held from bulk.
- Workspace switcher (F-S8-02) for people in several workspaces: name, role badge in words, keyboard shortcut; each workspace in its own on-device database.
- Viewer home and mode (F-S8-18, F-S8-05): View-only Today (banner, glance, deals needing attention, Last week, account reasoning), read-only pipeline, meetings and lessons, bodies left out of the view file while redaction is on, kits only with "Can read meeting kits".
- Account ownership (F-S8-07a) and hand-off on reassignment (F-S8-07b): assign an owner, filter by owner, move tasks and history, route replies to the account owner.
- Coaching notes in kits (F-S8-12), shown only to the first sales hire and the Owner; per-person email sharing level Private / Subject only / Shared (F-S8-14), applied before anything enters the shared logs.
- Owner away (F-S8-15a): away dates, or no reviews for 3 working days detected; sequences pause; banner for others; digest shows the oldest proposal's age. Owner recovery (F-S8-15b): a logged hand-off of the Drive folder to a named Admin while the Owner can still sign in; if the Owner's Google account is lost, Google's account recovery first, then a guided rebuild into a new workspace from a member's copy with an audit entry; never a silent takeover.
- Delegation (GC-A10): Owner can delegate Keep/Undo, proposals and Unverified acknowledgement to an Admin, logged; send approval never.
- Approval audit log view and CSV export (F-S8-06), safe for Google Sheets.
Out (do NOT do): agency workspaces, sign-off, client reports, cross-client list, compliance review, agency billing, hiding reply categories (BP-33).
Be ambitious inside the scope: two members editing the same draft offline then reconnecting, a member removed mid-session, a role changed while a form is open, a forged approval op from a member's device, an Owner away across a weekend, a Viewer with redaction off, and 50,000 log operations.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-32` row as failing tests, plus one merge-rule test per PERMISSIONS cell and the 3 invariants; commit and tag `bp-32-tests-first`. → Gate: all fail for the right reason.
2. Design spike (gate for everything else): first on a multi-user fake Drive added to tests/support (D652), then with three of Alicia's own free Google accounts (a `needs-alicia` issue with one plain sentence is opened at the start; everything else is built against the fake meanwhile), prototype the shared folder, Picker open, per-device log files, merge and compaction; prove (a) two devices editing offline converge to the same state, (b) a Viewer's write is refused by Drive, (c) a removed member gets no new data, (d) a forged approval op from a non-Owner device is rejected by every device, (e) 50,000 ops merge in under 5 s on a mid-range laptop, (f) normal use stays well inside Drive's free quotas, (g) a writer who overwrites, deletes or trashes another device's log or the key file loses nothing and is flagged, (h) a folder hand-off between two consumer Google accounts works with Drive's pending-owner step, or the guided rebuild fallback is proven (D651), (i) `writersCanShare` is off for members. Write docs/spec/SHARED_WORKSPACES.md and a D# (type: design). If any of (a)–(f) fails after the Resolution Loop, record the D# and stop for Alicia. → Gate: all six proven, D# recorded.
3. Shared folder, invites, roles, join flow, pending Owner. → Gate: F-S1-02 and F-S8-01 pass; a removed member's next sync gets nothing new.
4. Proposals and role-aware actions. → Gate: F-S3-11 and F-S8-17 pass.
5. Viewer view file, redaction and kit access. → Gate: F-S8-05 and F-S8-18 pass.
6. Ownership, hand-off, coaching notes, sharing levels. → Gate: F-S8-07a, F-S8-07b, F-S8-12 and F-S8-14 pass.
7. Owner away, recovery and delegation. → Gate: F-S8-15a, F-S8-15b and GC-A10 pass.
8. Audit view and export; switcher. → Gate: F-S8-06 and F-S8-02 pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETUP.approver | "Who approves sends? Me / Someone else" | Owner (first user) | First setup question | Picks one | Own home, or "Invite the person who approves" | Workspace; pending Owner seat if someone else; audit row | Invitee email not a Google account: plain message |
| PEOPLE.invite | "Invite" (email + role: Admin, Member, Viewer) | Owner, Admin | Settings → People | Sends an invite | Listed as Pending; "Data you share can't be recalled from their device" shown | Pending membership; Drive permission; Drive's own share notification (permissions.create with sendNotificationEmail; no Gmail send, D116); audit row | Existing member: says so; Admin cannot invite an Owner |
| PEOPLE.role | Role change | Owner; Admin for non-Owner rows | Member listed | Changes the role | New role shown | memberships.role; Drive permission changed; audit row | Owner row: not editable by Admin |
| PEOPLE.remove | "Remove" | Owner; Admin for non-Owner rows | Member listed | Confirms | Removed; Undo for 10 s | status removed; Drive permission revoked; audit row | Owner: never removable here |
| PEOPLE.delegate | Delegation switches (Keep/Undo, proposals, Unverified acknowledgement) | Owner | Admin listed | Turns one on | Shown on the Admin row | owner_delegations; audit row | No "approve sends" option exists |
| PEOPLE.kits | "Can read meeting kits" | Owner | Viewer listed | Turns it on | Viewer sees kits | memberships.can_read_kits; view file updated; audit row | – |
| DRAFT.propose | "Propose for approval" | Admin, Member (own accounts) | Draft ready | Presses it | "Waiting for {Owner}" | Proposal op; audit row | Owner: sees Approve instead |
| WS.redaction | "Hide draft and reply text from Viewers" | Owner | Settings → Workspace | Turns it off or on | Saved | workspaces.viewer_redaction; view file rebuilt; audit row | Admin: read-only |
| AWAY.set | "I'm away" dates | Owner | Settings or Today | Sets dates | Banner for others; sequences paused | owner_away; audit row | End before start: refused |
| ACCT.owner | Account owner picker / "Reassign" (single or bulk) | Owner, Admin | Account page or selection | Picks a person | Owner shown; tasks and history moved | accounts.owner_user_id; audit rows | – |
| COACH.note | Coaching note in a kit | Owner (write); first sales hire (read) | Kit open | Writes a note | Note shown to the hire | Note op | Others: not in their data at all |
| SHARE.level | Email sharing level | Each member for their own mail | Settings → Sharing | Picks Private / Subject only / Shared | Saved | Preference; audit row | – |
| OWNER.handoff | "Hand this workspace to…" | Owner | Settings → People | Picks an Admin and confirms with a Google sign-in click | New Owner after they accept | Drive ownership transfer; audit row | Not accepted in 7 days: nothing changes |
| AUDIT.export | "Export audit log (CSV)" | Owner, Admin | Settings → Audit | Exports | File downloads | Export logged | Cells starting with = + - @ neutralized |
| SWITCH.ws | Workspace switcher | Users in 2+ workspaces | Switcher open | Picks a workspace | Title, badge and data switch | last_used_at | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given step 2 Then the design record and D# show (a)–(i) proven, or the build stopped for Alicia (R37).
- Given a member's writer access used to overwrite, delete or trash the Owner's log or key file Then every device detects it, restores from its own copy and logs a security event (D651).
- Given "Someone else" at setup Then a pending Owner seat and invite exist and nothing can send until that Owner signs in on their own device (F-S1-02).
- Given every cell of the permissions matrix Then allowed cells succeed and "–" cells are refused by the merge on every device, with the screen hidden (Viewer) or greyed with a reason (others); "own" cells succeed only on owned items (F-S8-01).
- Given the invariants Then no role but the Owner can approve a send; no send while the Owner seat is pending; a Viewer has no write access in Drive (F-S8-01, F-S8-05).
- Given a forged approval or suppression-removal op written by a non-Owner device Then every device rejects it and logs a security event (F-S8-01, GC-A1).
- Given a delegated Admin When they approve a send Then refused; When they press Keep Then it works and is logged (GC-A10).
- Given a Member's proposal Then it shows waiting or returned state with age, the Owner sees "Prepared by {name}" with a diff, and it is held from bulk (F-S3-11, F-S8-17).
- Given a Viewer Then their data contains reasons but no draft or reply body while redaction is on, and kits only if allowed (F-S8-18, F-S8-05).
- Given away dates, or no reviews for 3 working days Then sequences pause and nothing sends until the Owner returns; the digest shows the oldest proposal's age (F-S8-15a).
- Given a removed member with the app open Then their next sync receives nothing new and their write attempts fail at Drive (DB-83, SEC-42).
- Given two members editing the same account offline When both reconnect Then all devices show the same result by the merge rules, and suppression is never lost (step 2 (a)).
- Given a reassignment Then tasks and history move and replies route to the new owner (F-S8-07b).
- Given coaching notes Then only the first sales hire and the Owner receive them (F-S8-12); Given each sharing level Then teammates receive only that level (F-S8-14).
- Given an Owner hand-off or recovery Then it leaves an audit entry and never happens without the new Owner accepting (F-S8-15b).
- Given every send Then it has an audit row, and the CSV export opens cleanly in Google Sheets (F-S8-06).
- Given a Member Then "own" permissions follow the assigned account owner (F-S8-07a).
- Given the workspace switcher Then it is keyboard reachable and the role is shown in words, not only color (F-S8-02).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-32-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-32 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 19/19 — pasted output.
- Bug-register rows for BP-32 (home + also) with a passing test: 100% — `bugs_for.py BP-32 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-32-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
