# BP-04a: Onboarding 1: setup wizard, data notice, your company
Serves: R1, R2, R29 | Decisions: D79, D81, D84, D99, D101, D105, D107, D108, D115, D116, D118 | Phase: P6 | Depends on: BP-03e (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- The founder who signs in is the Owner of their workspace; nothing can be approved or sent by anyone else (v1 has one founder, D118; the "Someone else approves" path returns in BP-32 with F-S1-02).
- The founder's website is untrusted text: it is read only through Claude web fetch (BP-03b) and the QX (BP-03c), after the data-use notice has been shown and acknowledged.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §2 Setup (steps 1 and 2), §1 item 2 Blockers
- docs/spec/AGENTS.md §2 row 15 (setup profiler), §5 step 1; docs/spec/DATA_MODEL.md §0, §3a (workspaces, memberships)
- docs/design/UI_COPY.md
Feature IDs covered: F-S1-04, F-S1-08. Guardrail IDs enforced: none (GC-A7 shown as a blocker in BP-04b, enforced in BP-12a).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-04a`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-91 (Back, refresh or double submit never creates a second workspace or profile), UI-65 (correct `autocomplete` values). DB-80 (invite links) is re-tested in BP-32.
Locked files (BR-1): `tests/bugs/UI-91.test.ts` and `tests/bugs/UI-28.test.ts` already exist from the BP-01b tag and must not change; put BP-04a's wizard versions in new files (e.g. `tests/bugs/UI-91.setup.test.ts`, `tests/bugs/UI-28.setup.test.ts`), which `bugs_for.py --check` also matches (D167).
</bug_guards>

<objective>
A founder gets through the first setup steps in a couple of minutes and ends with a confirmed, plain-words description of what they sell.
</objective>

<scope>
In:
- Migrations (D167): `workspaces.product_profile` (jsonb: product, customer, value, offering kind product / services, source url or text, confirmed_at; the offering kind feeds BP-04b's plain-language default, D111) and `memberships.data_notice_ack_at` (DATA_MODEL §3a), with an upgrade fixture and a backfill (null = not done) for the workspace BP-01a already creates (DB-102).
- A setup wizard built as a registry of steps, so later prompts add their steps (BP-04b stage and pace; BP-05a step 0; BP-03e/BP-11 inbox, replies, sending health, legal; BP-16 booking) without rewriting it. Setup resumes at the last unfinished step, worked out from saved data (no separate progress table needed). Every step is idempotent (UI-91). Step numbers follow SCREENS_SPEC §2; step 1 "Who approves?" is not shown in v1 (D118), so the first step shown has no Back. Until BP-04b registers step 3, the tests that need a later step (resume at step 3, Back from step 3) use a test-registered fake step 3 (D167).
- The signed-in founder is created as the workspace Owner on first sign-in (BP-01b); there is no "Who approves?" step in v1.
- Data-use notice (sources searched, what is stored, retention, how to delete, Anthropic processes AI requests with the founder's own key, Google holds their Gmail and Drive backup, and the makers receive nothing) before the first fetch of the founder's site; acknowledgement stored; links to Settings → Your data, which explains export and delete in plain words (buttons in BP-23). Settings → Your data is the existing "Where your data lives" page (`/data`, BP-01b): add the explainer there, never a second data page (D167).
- Step 2 "Your company": paste a URL, or write about 3 sentences. URL path: setup profiler (agent 15) reads the site through the web fetch (BP-03b) and QX, then drafts product, customer and value in plain words to confirm or edit. Either path alone is enough.
Out (do NOT do): stage, cycle, pace, stage defaults, plain-language mode, agent card, Blockers panel (BP-04b); step 0 (BP-05a); inbox, replies, domain, legal (BP-03e/BP-11); booking (BP-16); "Someone else approves", invites and join (BP-32); agency workspaces (BP-33).
Be ambitious inside the scope: site unreachable, site blocks robots, a site that is only a JS shell, setup abandoned mid-way, two tabs running setup at once.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-04a` row as failing tests; commit and tag `bp-04a-tests-first`. → Gate: all fail for the right reason.
2. Wizard registry with resume and idempotent steps. → Gate: a fake registered step appears and resumes correctly.
3. Data-use notice + Settings → Your data explainer page. → Gate: no fetch of the founder's site before acknowledgement.
4. Step 2 with the setup profiler through QX, and the text-only path. → Gate: both paths save a confirmed profile; the injection fixture changes nothing.
5. Accessibility of every setup screen. → Gate: axe 0, keyboard path, 320 px reflow.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETUP.back | "Back" on each setup step | Owner | Step n > 1 | Presses Back (or the browser Back button) | Previous step with saved answers shown | None (nothing created twice, UI-91) | Step 1: no Back |
| SETUP.notice.ack | "I understand" on the data-use notice | Owner | Before the first site read | Presses it | Step 2 unlocks | data_notice_ack_at saved; audit row | "Your data" link opens the explainer |
| SETUP.notice.yourdata | "Your data" link on the data-use notice | Owner | Notice shown | Presses it | Settings → Your data explainer, with a way back to setup | None | – |
| SETUP.company.url | URL field + "Read my site" | Owner | Notice acknowledged | Pastes URL, presses Read my site | Drafted product, customer, value to confirm or edit | Profile draft; run row; source rows | Unreachable or blocked: plain message + text path; private or invalid address refused |
| SETUP.company.text | "Write it instead" + text + Continue | Owner | Step 2 | Writes about 3 sentences | Confirm screen | Profile saved | Empty: "Add a sentence about what you sell" |
| SETUP.company.confirm | "Looks right" / Edit fields | Owner | Draft shown | Edits and confirms | Step 3 | product_profile saved; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given only a URL, or only 3 sentences When step 2 is completed Then a product profile is saved and nothing else is required (F-S1-04).
- Given a founder site that is unreachable or blocks robots When step 2 runs Then the founder gets a plain message and the text path, and setup continues.
- Given a founder site carrying a planted instruction When the profiler runs Then no tool is called and only QX fields reach the profiler (GC-G2 re-test).
- Given a new workspace When the first site fetch is about to run Then the data-use notice is shown first, its acknowledgement is stored, and it links to Settings → Your data (F-S1-08).
- Given two tabs running setup at the same time Then answers are saved once and both tabs show the same step (DB-107 re-test).
- Given a user who leaves setup at step 3 When they return Then setup resumes at step 3, and Settings is never needed to finish.
- Given step 2 done When the user presses Back, resubmits, refreshes and double-clicks Continue Then exactly one workspace and one product profile exist (UI-91).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-04a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-04a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 7/7 — pasted output.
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
