# BP-32: Shared workspaces 1: sync design spike, roles, Viewer, ownership, Owner away, audit export
Feature IDs include F-S8-05 (Viewer mode) and F-S8-17 (role-aware actions). Serves: R1, R12, R23, R29, R37 | Decisions: D79, D80, D81, D84, D99, D115, D118 | Depends on: BP-31 (merged) | Recommended effort: high (roles, approvals and merge rules are Tier 1; the whole prompt is Tier 1 except the screens noted)
Status: approved, lean rewrite (D200)

<objective>
A founder can bring in teammates and stakeholders at no cost: everyone sees and does only what their role allows, the founder stays the only approver and sender, and nothing slips out while they're away.
</objective>

## Tier 1 rules this touches (verbatim)
- Spend zero dollars (R37): sharing uses only the free Google Drive API and Google sign-in; no server, database host or paid sync service.
- Step 1 is a design spike with a hard gate: if the shared-Drive design cannot meet the gate, run the Resolution Loop first; if (a)-(f) still fail, record a D#, open a `needs-alicia` issue and do not build the rest.
- No role but the Owner can approve a send, and every send leaves only from the Owner's device and Gmail; send approval is never delegable. Approvals, sends, suppression changes and settings written by anyone else are rejected by every device's merge, not just hidden in the screen.
- Viewers and removed members are limited by Google Drive's own sharing (read-only or no access), not by hidden buttons; data already on someone's device cannot be recalled and the invite screen says so.
- When the Owner is away, sequences pause; nothing ages into a burst when they return.

## Must work
1. **Design spike (gate).** On a multi-user fake Drive in tests/support (D652), then with three of Alicia's free Google accounts (`needs-alicia` issue opened at the start; build against the fake meanwhile). Workspace = a Drive folder created by the app (`drive.file`, requested only on first use of sharing; the AIza key check narrowed to that one config file), opened by members through Google Picker (one restricted browser API key; add exactly `https://apis.google.com` and `https://docs.google.com` to CSP, SEC-50 and tooling/checks/site.mjs, scoped by lint to the sharing module). Each device appends signed operations to its own log file; every device merges all logs with fixed rules: Owner device key pinned by members on joining with fingerprint shown to both; roles are Owner-signed certificates; every op signed by a certified device; Drive `lastModifyingUser` is a second check (D651); field-level last-writer-wins on a hybrid clock; suppression is a union and never shrinks; approvals, sends, suppression removals, settings and role changes accepted only from the Owner's key; 60 s pickup while open; Owner device compacts logs; Viewers read only a redacted view file; each member uses their own AI key. Prove: (a) two devices editing offline converge, (b) a Viewer's write is refused by Drive, (c) a removed member gets no new data, (d) a forged approval op from a non-Owner is rejected by every device, (e) 50,000 ops merge in under 5 s, (f) normal use is inside Drive's free quotas, (g) a writer who overwrites or deletes another device's log loses nothing and is flagged, (h) folder hand-off between two consumer accounts works or the guided rebuild is proven, (i) `writersCanShare` is off for members. Write docs/spec/SHARED_WORKSPACES.md and a D# (type: design).
2. Setup question "Who approves sends? Me / Someone else" (pending Owner seat plus invite; nothing sends until that Owner signs in on their own device); 3-step join.
3. Roles from Settings, People: Admin, Member (Drive writer), Viewer (reader on the view file). One merge-rule test per PERMISSIONS matrix cell plus the 3 invariant tests. Role change and removal change Drive access at once.
4. Proposals: "Propose for approval", Waiting for {Owner} with age and one nudge a day, Returned with the Owner's note, "Prepared by {name}" with a diff, edited items held from bulk.
5. Viewer home and view file: reasons but no draft or reply bodies while redaction is on; kits only with "Can read meeting kits". Workspace switcher with role in words and keyboard access.
6. Account ownership and reassignment (tasks, history and reply routing move), coaching notes (first sales hire and Owner only), per-person email sharing level (Private / Subject only / Shared) applied before anything enters the logs.
7. Owner away (dates, or 3 working days without reviews): sequences pause, banner, digest shows oldest proposal age. Owner hand-off to a named Admin with acceptance, or, if the Owner's Google account is lost, Google account recovery first, then a guided rebuild into a new workspace from a member's copy with an audit entry; never a silent takeover. Delegation (GC-A10) of Keep/Undo, proposals and Unverified acknowledgement; never send approval.
8. Audit view and CSV export, safe for Google Sheets (cells starting `= + - @` neutralized).


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- SETUP.approver (invitee not a Google account: plain message); PEOPLE.invite (invites use Drive's own share notification via permissions.create sendNotificationEmail, never Gmail send, D116; shows "Data you share can't be recalled from their device"; existing member says so; Admin cannot invite an Owner); PEOPLE.role (Owner row not editable by Admin); PEOPLE.remove (Owner never removable; Undo for 10 s); PEOPLE.delegate (no "approve sends" option exists); PEOPLE.kits; WS.redaction (Admin read-only); AWAY.set (end before start refused); OWNER.handoff (not accepted in 7 days: nothing changes); COACH.note; SHARE.level; AUDIT.export. Exactly one Owner counting pending seats (DB-81). DRAFT.propose, ACCT.owner and SWITCH.ws are Tier 2.

<acceptance_tests>
- Given the spike Then the design record and D# show (a)-(i) proven, or the build stopped with a D# and issue (R37). [Tier 1]
- Given a member's writer access used to overwrite, delete or trash the Owner's log or key file Then every device detects it, restores from its own copy and logs a security event (D651). [Tier 1]
- Given "Someone else" at setup Then a pending Owner seat and invite exist and nothing can send until that Owner signs in (F-S1-02). [Tier 1]
- Given every permissions-matrix cell Then allowed cells succeed and "-" cells are refused by the merge on every device, hidden (Viewer) or greyed with a reason (others); "own" cells succeed only on owned items (F-S8-01). [Tier 1]
- Given the invariants Then no role but the Owner can approve a send; no send while the Owner seat is pending; a Viewer has no write access in Drive. [Tier 1]
- Given a forged approval or suppression-removal op from a non-Owner device Then every device rejects it and logs a security event (GC-A1). [Tier 1]
- Given a delegated Admin When they approve a send Then refused; When they press Keep Then it works and is logged (GC-A10). [Tier 1]
- Given a Member's proposal Then it shows waiting or returned with age, the Owner sees "Prepared by {name}" with a diff, and it is held from bulk (F-S3-11).
- Given a Viewer Then their data has reasons but no draft or reply body while redaction is on, and kits only if allowed (F-S8-18). [Tier 1]
- Given away dates or no reviews for 3 working days Then sequences pause and nothing sends until the Owner returns; the digest shows the oldest proposal's age (F-S8-15a). [Tier 1]
- Given a removed member with the app open Then their next sync gets nothing new and their writes fail at Drive (DB-83, SEC-42). [Tier 1]
- Given two members editing one account offline When both reconnect Then all devices show the same result and suppression is never lost. [Tier 1]
- Given a reassignment Then tasks and history move and replies route to the new owner (F-S8-07b); Given a Member Then "own" permissions follow the assigned account owner (F-S8-07a). [Tier 1]
- Given coaching notes Then only the first sales hire and the Owner receive them; given each sharing level Then teammates receive only that level (F-S8-12, F-S8-14). [Tier 1]
- Given an Owner hand-off or recovery Then it leaves an audit entry and never happens without the new Owner accepting (F-S8-15b). [Tier 1]
- Given every send Then it has an audit row, and the CSV opens cleanly in Google Sheets (F-S8-06). [Tier 1]
- Given the workspace switcher Then it is keyboard reachable and shows the role in words (F-S8-02).
</acceptance_tests>

## Out of scope
Agency workspaces, sign-off, client reports, cross-client list, compliance review, agency billing, hiding reply categories (BP-33). Rare cases (member removed mid-session, role changed with a form open, 50,000-op stress beyond gate (e), Viewer with redaction off) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-32` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-32`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D650-D659). Log to docs/build-log/BP-32.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
