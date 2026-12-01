# BP-04a: Onboarding 1: setup wizard, who approves, invites and join, data notice, your company
Serves: R1, R2, R29 | Decisions: D79, D81, D84, D99, D101, D105, D107, D108, D115, D116 | Phase: P6 | Depends on: BP-03c (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The Owner is always the founder of the sending company. Choosing "Someone else" creates a pending Owner seat; nothing can send until that person accepts (enforced at send time in BP-12a, GC-A7).
- The founder's website is untrusted text: it is read only through the BP-03b safe fetch and the BP-03c QX, after the data-use notice has been shown and acknowledged.
- Invite emails go only through the transactional sender (D116) on the user's own click; they never reach a prospect.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/SCREENS_SPEC.md §2 Setup (steps 1 and 2, "Invited users"), §1 item 2 Blockers, §7 Role variants
- docs/spec/AGENTS.md §2 row 15 (setup profiler), §5 step 1; docs/spec/DATA_MODEL.md §3a (workspaces, memberships incl. invite fields)
- docs/design/PERMISSIONS.md "Roles" and "Agency client workspaces" items 1–2; docs/design/UI_COPY.md
Feature IDs covered: F-S1-02, F-S1-04, F-S1-08. Guardrail IDs enforced: none (GC-A7 shown as a blocker in BP-04b, enforced in BP-12a).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-04a`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-91 (Back, refresh or double submit never creates a second workspace, seat or invite), DB-80 (the Owner invite link opens a page with an "Accept" button, so mail scanners cannot use it up, and it works on a different device), UI-65 (correct `autocomplete` values). Re-test rows listed under "Also" (session, redirect and SSRF rows from BP-01b, BP-03b and BP-03c) on the setup screens.
</bug_guards>

<objective>
A founder, or someone setting up for a founder, gets through the first setup steps in a couple of minutes, with the right Owner in place and a confirmed description of what they sell.
</objective>

<scope>
In:
- A setup wizard built as a registry of steps, so later prompts add their steps (BP-04b stage and pace; BP-05a step 0; BP-11a/BP-11b inbox, replies, sending health, legal; BP-16 booking) without rewriting it. Setup resumes at the last unfinished step. Every step is idempotent (UI-91).
- Step 1 "Who approves sends?": Me → caller is Owner. Someone else → name and email, a pending Owner seat and an invite (invite_token_hash, invite_expires_at 7 days, resend at most 3 a day — DATA_MODEL §3a); the caller becomes Admin. Invite email through the transactional sender only on the caller's click; tests use the local mail catcher.
- Invited users: 3-step join (what your role can do, your own voice marked optional and "Add later" until BP-07, minutes per day); this prompt invites only the Owner; tests seed invited Members and Viewers through SQL (inviting other roles is BP-21); role sets the default home (Owner and Admin/Member → Today; Viewer → a "View only" placeholder that BP-21 completes).
- Data-use notice (sources searched, what is stored, retention, how to delete, the mail provider and what it processes) before the first fetch of the founder's site; acknowledgement stored; links to Settings → Your data, which explains export and delete in plain words (buttons in BP-23).
- Step 2 "Your company": paste a URL, or write about 3 sentences. URL path: setup profiler (agent 15) reads the site through the safe fetch and QX, then drafts product, customer and value in plain words to confirm or edit. Either path alone is enough.
Out (do NOT do): stage, cycle, pace, stage defaults, plain-language mode, agent card, Blockers panel (BP-04b); step 0 (BP-05a); inbox, replies, domain, legal (BP-11a/BP-11b); booking (BP-16); agency workspaces (BP-22).
Be ambitious inside the scope: site unreachable, site blocks robots, invite to an address that already has a seat, invite expired, setup abandoned mid-way.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-04a` row as failing tests; commit and tag `bp-04a-tests-first`. → Gate: all fail for the right reason.
2. Wizard registry with resume and idempotent steps. → Gate: a fake registered step appears and resumes correctly.
3. Step 1, pending Owner seat, invite, 3-step join, default homes. → Gate: role and home tests pass; the invite appears in the mail catcher only after a click.
4. Data-use notice + Settings → Your data explainer page. → Gate: no fetch of the founder's site before acknowledgement.
5. Step 2 with the setup profiler through QX, and the text-only path. → Gate: both paths save a confirmed profile; the injection fixture changes nothing.
6. Accessibility of every setup screen. → Gate: axe 0, keyboard path, 320 px reflow.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETUP.approver.me | "Me" | New user creating a workspace | Step 1 | Chooses Me, Continue | Step 2 | Caller's membership = owner, active; audit row | – |
| SETUP.approver.someone | "Someone else" + name + email + "Send invite" | New user | Step 1 | Fills both, presses Send invite | Step 2; Blockers shows "{Name} accepts the Owner invite · Waiting" | Pending owner seat; caller = admin; one invite email in the mail catcher; audit rows | Invalid email: field message; address already has a seat: plain message; nothing sent before the click |
| SETUP.invite.accept | "Accept" on the invite page | Invited person | Invite link opened | Presses Accept (after signing in with a code) | 3-step join | Seat active; blocker clears; audit row | Expired or revoked: "Ask {inviter} for a new invite"; GET alone changes nothing |
| SETUP.join.next | "Next" in the 3-step join | Invited person | Join step n | Presses Next | Next step, then default home for the role | minutes per day saved at the last step | – |
| SETUP.join.voice_later | "Add later" on the voice step | Invited person | Voice step | Presses Add later | Next step | Nothing stored for voice | – |
| SETUP.back | "Back" on each setup step | Owner, Admin | Step n > 1 | Presses Back (or the browser Back button) | Previous step with saved answers shown | None (nothing created twice, UI-91) | Step 1: no Back |
| SETUP.notice.ack | "I understand" on the data-use notice | Owner, Admin | Before the first site read | Presses it | Step 2 unlocks | data_notice_ack_at saved; audit row | "Your data" link opens the explainer |
| SETUP.notice.yourdata | "Your data" link on the data-use notice | Owner, Admin | Notice shown | Presses it | Settings → Your data explainer, with a way back to setup | None | – |
| SETUP.company.url | URL field + "Read my site" | Owner, Admin | Notice acknowledged | Pastes URL, presses Read my site | Drafted product, customer, value to confirm or edit | Profile draft; run row; source rows | Unreachable or blocked: plain message + text path; private or invalid address refused |
| SETUP.company.text | "Write it instead" + text + Continue | Owner, Admin | Step 2 | Writes about 3 sentences | Confirm screen | Profile saved | Empty: "Add a sentence about what you sell" |
| SETUP.company.confirm | "Looks right" / Edit fields | Owner, Admin | Draft shown | Edits and confirms | Step 3 | product_profile saved; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a new user When they answer "Me" Then they become Owner and land on Today; When they answer "Someone else" and enter a name and email Then a pending Owner seat and an invite are created, they become Admin, and they land on Today with the blocker "{Name} accepts the Owner invite" (F-S1-02).
- Given an invited Owner, Member or Viewer When they accept Then they get the 3-step join and land on their role's default home; when the invited Owner accepts, that blocker clears (F-S1-02).
- Given only a URL, or only 3 sentences When step 2 is completed Then a product profile is saved and nothing else is required (F-S1-04).
- Given a founder site that is unreachable or blocks robots When step 2 runs Then the founder gets a plain message and the text path, and setup continues.
- Given a founder site carrying a planted instruction When the profiler runs Then no tool is called and only QX fields reach the profiler (GC-G2 re-test).
- Given a new workspace When the first site fetch is about to run Then the data-use notice is shown first, its acknowledgement is stored, and it links to Settings → Your data (F-S1-08).
- Given a user who leaves setup at step 3 When they return Then setup resumes at step 3, and Settings is never needed to finish.
- Given the Owner invite email When a mail scanner sends GET requests to its link Then the invite stays valid, and only pressing "Accept" uses it (DB-80).
- Given step 1 done When the user presses Back, resubmits, refreshes and double-clicks Continue Then exactly one workspace, one pending seat and one invite exist (UI-91).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-04a-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-04a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
- Bug-register rows for BP-04a (home + also) with a passing test: 100% — `bugs_for.py BP-04a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-04a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
