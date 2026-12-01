# BP-04: Onboarding: who approves, your company, stage, sales cycle, data notice
Serves: R1, R2, R15, R28, R29, R35 | Decisions: D79, D81, D84, D86, D99, D101, D104, D105, D107, D108 | Phase: P6 | Depends on: BP-03c (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M65, D110) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The Owner is always the founder of the sending company. Choosing "Someone else" creates a pending Owner seat; nothing can send until that person accepts, and the app shows this as a blocker (enforced at send time in BP-12, GC-A7).
- The founder's website is untrusted text: it is read only through the BP-03b safe fetch and the BP-03c QX, after the data-use notice has been shown and acknowledged.
- Stage defaults are data (agent_configs, rubrics, rules), never code; every default is editable, and a stage switch keeps history.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references", then:
- docs/design/SCREENS_SPEC.md §2 Setup (steps 1, 2, 3, 5 and "Invited users"), §1 item 2 Blockers, §7 Role variants, §8
- docs/design/STAGE_PLAYBOOKS.md §1 (picker descriptions), §2 (10 criteria per stage), §5 (sequence and stop rules), §7 (decision rules), §9 (customizable vs locked)
- docs/spec/AGENTS.md §2 row 15 (setup profiler), §5 step 1, §6 (config is data; stage switch); docs/DECISIONS.md D104 (stage switch keeps approved sequences running)
- docs/spec/DATA_MODEL.md §3a (workspaces, workspace_stage_history, memberships), §3b (agent_configs, icp_rubrics, icp_criteria), §3e (stage_rules), §10 S1
- docs/design/PERMISSIONS.md "Roles" and "Agency client workspaces" items 1–2; docs/design/UI_COPY.md
- research/AG-15-flows-gaps/FINDINGS.md C1–C3 (slip-flag thresholds by cycle length)
Feature IDs covered: F-S1-02, F-S1-04, F-S1-05, F-S1-07, F-S1-08, F-S1-13, F-S9-09. Guardrail IDs enforced: none (GC-A7 shown here as a blocker, enforced in BP-12).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-04`. Every printed row becomes a test committed before the code. Key rows: UI-91 (Back, refresh or double submit never creates a second workspace, seat or invite: every step is idempotent and reads state from the server), DB-80 (the Owner invite link opens a page with an "Accept" button, so mail scanners cannot use it up, and it works on a different device), UI-65 (autofill never puts personal data into the company or founder-name fields: correct `autocomplete` values). Re-test rows listed under "Also" for BP-04 (session, redirect and SSRF rows from BP-01b, BP-03b and BP-03c) on the setup screens.
</bug_guards>

<objective>
A founder, or someone setting up for a founder, finishes setup in a few minutes without opening Settings, and the workspace holds a confirmed product profile, the right Owner, and stage-specific defaults the founder can change.
</objective>

<scope>
In:
- A setup wizard built as a registry of steps, so later prompts add their steps (step 0 in BP-05; inbox, replies, sending health, legal and booking in BP-11/BP-16) without rewriting it. Setup resumes at the last unfinished step.
- Step 1 "Who approves sends?": Me → caller is Owner. Someone else → name and email, a pending Owner seat and an invite; the caller becomes Admin. Invite email only on the caller's own click (product sign-in email, not outreach); tests use the local mail catcher.
- Invited users: 3-step join (this prompt invites only the Owner; tests seed invited Members and Viewers through SQL, because inviting other roles is BP-21) (what your role can do, your own voice marked optional and "Add later" until BP-07, minutes per day); role sets the default home (Owner and Admin/Member → Today; Viewer → a "View only" placeholder that BP-21 completes).
- Data-use notice (sources searched, what is stored, retention, how to delete) before the first fetch of the founder's site; acknowledgement stored; links to Settings → Your data, which explains export and delete in plain words (the buttons arrive in BP-23).
- Step 2 "Your company": paste a URL, or write about 3 sentences. URL path: setup profiler (agent 15) reads the site through the fetch layer and QX, then drafts product, customer and value in plain words for the founder to confirm or edit. Either path alone is enough.
- Step 3 "Where you are": the three traction answers in SCREENS_SPEC §2 step 3 map one-to-one to pre-seed, seed and Series A+, with the STAGE_PLAYBOOKS §1 descriptions and "This sets your starting playbook. Change it any time."
- Sales-cycle question (<1 month / 1–3 / 3–6 / 6+ months) right after step 3; sets per-reason slip-flag defaults in stage_rules from AG-15 C3, labelled "our estimate" where judgment.
- Step 5 "Time and pace": minutes per day (10 / 20 / 30, stored on the membership), sends per day shown as "Starts at 10 a day and grows to at most 30" (limits enforced in BP-12), weekly goal (workspaces.weekly_goal: meetings per week, or commitments per month at pre-seed, matching the SCREENS_SPEC §1 stage goal; choices 1–10, default 3).
- Stage seeding: for the chosen stage, create agent_configs v1, the 10-criterion rubric with required flags and freshness windows, stage_rules and the sequence template from STAGE_PLAYBOOKS, as seed data files reviewed against the doc.
- Settings → Basics → Stage: switch with a "what will change" preview; a new config version; history row; old row closed. Editors for rubric criteria, required flags, windows, stage rules and the sequence template; each save creates a new config version. Locked items are exactly the STAGE_PLAYBOOKS §9 "Locked" column, shown as fixed, not editable.
- Plain-language mode (F-S9-09, D111): on by default when the traction answer is "No customers yet" or the product profile says services; switch in Settings → Basics; it swaps words through the BP-02 word list (UI_COPY §3 rule 10) on every screen.
- First-run card "What the agent does / never does" and the reusable "AI can be wrong on facts" note component (BP-08 places it in the queue).
- Blockers panel on Today listing unfinished setup items with status and one action (for example "{Name} accepts the Owner invite · Waiting 2 days · Resend link").
Out (do NOT do): step 0 (BP-05); inbox, reply capture, domain check, legal identity, booking link (BP-11, BP-16); the mailbox connect link for a pending Owner (BP-11); the "Keep or redraft for {stage}?" question for active accounts (BP-09, once approved sequences exist); queue sizing from minutes (BP-08); voice profile (BP-07); agency-managed workspaces and sign-off (BP-22); full Viewer home (BP-21); sample workspace (BP-24).
Be ambitious inside the scope: handle empty, error and edge states (site unreachable, site blocks robots, invite to an address that already has a seat, invite expired, user abandons setup mid-way), not just the happy path.
</scope>

<steps>
1. Wizard registry, resume logic, Blockers panel. → Gate: a fake registered step appears in the wizard and as a blocker until done.
2. Step 1 + pending Owner seat + invite + 3-step join + default homes. → Gate: role and home tests pass; the invite appears in the local mail catcher only after a click.
3. Data-use notice + Settings → Your data explainer page. → Gate: no fetch of the founder's site is possible before acknowledgement (test).
4. Step 2 with the setup profiler through QX, and the text-only path. → Gate: both paths save a confirmed product profile; the injection fixture on a founder site changes nothing.
5. Step 3 + sales-cycle question + stage seeding from STAGE_PLAYBOOKS (seed files checked against the doc by a test that compares criterion labels and counts). → Gate: three stages give three different default sets.
6. Step 5 time and pace. → Gate: minutes stored; copy matches SCREENS_SPEC §2.
7. Stage switch with preview, versioning and history; editors for every customizable default. → Gate: switch and edit tests pass; locked items cannot be edited.
8. First-run agent card + "AI can be wrong on facts" note component. → Gate: card text test passes; axe and reflow pass on every setup screen.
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
| SETUP.notice.yourdata | "Your data" link on the data-use notice | Owner, Admin | Notice shown | Presses it | Settings → Your data explainer, with a way back to setup | None | – |
| HELP.agentcard | "What the agent does" in Help | All | Card dismissed earlier | Opens it from Help | The same card | None | – |
| SETTINGS.plain.toggle | "Plain language" switch | Owner, Admin, Member | Settings → Basics | Turns it on or off | Every screen's words switch at once (for example "sequence" ↔ "follow-up emails"); status line "Saved" | Preference saved per user; audit row | – |
| SETTINGS.stage.cancel | "Cancel" on the stage-switch preview | Owner, Admin | Preview shown | Presses Cancel | Preview closes; stage unchanged | No change | – |
| SETUP.notice.ack | "I understand" on the data-use notice | Owner, Admin | Before the first site read | Presses it | Step 2 unlocks | data_notice_ack_at saved; audit row | "Your data" link opens the explainer |
| SETUP.company.url | URL field + "Read my site" | Owner, Admin | Notice acknowledged | Pastes URL, presses Read my site | Drafted product, customer, value to confirm or edit | Profile draft; run row; source rows | Unreachable or blocked: plain message + text path; private or invalid address refused |
| SETUP.company.text | "Write it instead" + text + Continue | Owner, Admin | Step 2 | Writes about 3 sentences | Confirm screen | Profile saved | Empty: "Add a sentence about what you sell" |
| SETUP.company.confirm | "Looks right" / Edit fields | Owner, Admin | Draft shown | Edits and confirms | Step 3 | product_profile saved; audit row | – |
| SETUP.stage.pick | Traction choices | Owner, Admin | Step 3 | Picks one, Continue | Sales-cycle question | Stage history row; config v1, rubric, rules, sequence template seeded | – |
| SETUP.cycle.pick | Sales-cycle choices | Owner, Admin | After step 3 | Picks one | Step 5 | sales_cycle + slip defaults in stage_rules | – |
| SETUP.pace.save | Minutes 10/20/30 + weekly goal + Continue | Owner, Admin | Step 5 | Picks and continues | Today (with remaining blockers) | time_budget_min, goal saved | – |
| SETUP.agentcard.ok | "Got it" on the agent card | All, first run | First visit to Today | Presses Got it | Card closes, stays reachable from Help | Seen flag saved | – |
| BLOCKER.action | Each blocker's action ("Resend link" …) | Owner, Admin | Blocker shown | Presses it | Status updates; status line announces | Per action; audit row | Resend limit reached: plain wait time; Member/Viewer: no action |
| SETTINGS.stage.switch | "Change stage" → preview → "Switch" | Owner, Admin | Settings → Basics | Picks a stage, reviews preview, presses Switch | New stage chip; preview list of what changed | New config version; history row; audit row | Cancel: nothing changes |
| SETTINGS.defaults.save | Save on each default editor (criteria, required, windows, rules, sequence template) | Owner, Admin | Editor open | Edits and saves | Saved state; Undo available | New config version; audit row | Locked rules: shown fixed, no input; invalid value: field message |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a new user When they answer "Me" Then they become Owner and land on Today; When they answer "Someone else" and enter a name and email Then a pending Owner seat and an invite are created, they become Admin, and they land on Today with the blocker "{Name} accepts the Owner invite" (F-S1-02).
- Given an invited Owner, Member or Viewer When they accept Then they get the 3-step join and land on their role's default home; when the invited Owner accepts, that blocker clears (F-S1-02).
- Given only a URL, or only 3 sentences When step 2 is completed Then a product profile is saved and nothing else is required (F-S1-04).
- Given a founder site that is unreachable or blocks robots When step 2 runs Then the founder gets a plain message and the text path, and setup continues.
- Given a founder site carrying a planted instruction When the profiler runs Then no tool is called and only QX fields reach the profiler (GC-G2 re-test).
- Given the test workspace When each of the three stages is chosen Then the rubric criteria, required flags, windows, sequence template and decision rules differ per STAGE_PLAYBOOKS (F-S1-05).
- Given a workspace on seed When the founder switches to Series A+ Then a preview lists what changes, a new config version is created, the history keeps both stages, and existing records keep their config_version (F-S1-05).
- Given any customizable default When the founder edits it Then a new config version is saved; Given a locked rule Then it shows as fixed and cannot be changed (F-S1-05).
- Given a new workspace When the first site fetch is about to run Then the data-use notice is shown first, its acknowledgement is stored, and it links to Settings → Your data (F-S1-08).
- Given the first run When the agent card shows Then it lists what the agent finds, drafts and prepares, and that it never sends without approval and never sends on LinkedIn (F-S1-07).
- Given each sales-cycle answer When saved Then the slip-flag defaults in stage_rules change accordingly (F-S1-13).
- Given a user who leaves setup at step 3 When they return Then setup resumes at step 3, and Settings is never needed to finish.
- Given the Owner invite email When a mail scanner sends GET requests to its link Then the invite stays valid, and only pressing "Accept" uses it (DB-80).
- Given the traction answer "No customers yet" When setup finishes Then plain-language mode is on and Today says "follow-up emails" instead of "sequence"; When the user turns it off in Settings Then the words switch back on every screen (F-S9-09).
- Given step 1 done When the user presses Back, resubmits, refreshes and double-clicks Continue Then exactly one workspace, one pending seat and one invite exist (UI-91).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-04-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-04 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 15/15 — pasted output.
- Bug-register rows for BP-04 (home + also) with a passing test: 100% — `bugs_for.py BP-04 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
- Time from sign-in to finished setup steps 1–5 (test user, URL path): ≤5 minutes, our estimate — e2e timing.
- Stage defaults that differ from STAGE_PLAYBOOKS: 0 — seed-file test.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-04-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
