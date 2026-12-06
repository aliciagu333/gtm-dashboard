# BP-04b: Onboarding 2: stage, sales cycle and pace, stage defaults and switch, plain-language mode, agent card, blockers
Serves: R15, R28, R29, R35 | Decisions: D86, D99, D104, D108, D111, D115, D118 | Phase: P6 | Depends on: BP-04a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Stage defaults are data (agent_configs, rubrics, rules), never code; every customizable default is editable, locked items stay fixed, and a stage switch keeps history.
- Blockers tell the founder, in plain words, everything that stops sending.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §2 Setup steps 3 and 5, §1 header and item 2 Blockers
- docs/design/STAGE_PLAYBOOKS.md §1 (picker descriptions), §2 (10 criteria per stage), §5 (sequence and stop rules), §7 (decision rules), §9 (customizable vs locked)
- docs/spec/AGENTS.md §6 (config is data; stage switch); docs/DECISIONS.md D104 (approved sequences keep running), D111 (plain-language mode)
- docs/spec/DATA_MODEL.md §3a (workspace_stage_history), §3b (agent_configs, icp_rubrics, icp_criteria), §3e (stage_rules), §10 S1
- research/AG-15-flows-gaps/FINDINGS.md C1–C3 (slip-flag thresholds by cycle length); docs/design/UI_COPY.md §3 rule 10
Feature IDs covered: F-S1-05, F-S1-07, F-S1-13, F-S9-09. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-04b`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new table here gets constraints, an upgrade fixture and a backfill for existing data (DB-102).
</bug_guards>

<objective>
The founder picks where their company is, and the product loads expert defaults for that stage that they can see, change and switch any time — in their own plain words.
</objective>

<scope>
In:
- Migrations: workspace_stage_history, agent_configs, icp_rubrics, icp_criteria, stage_rules (DATA_MODEL §3a/§3b/§3e) with constraints and an upgrade fixture (BP-01a). Also (D168): `workspaces.current_stage`, `sales_cycle`, `weekly_goal`; `memberships.time_budget_min`, `agent_card_seen_at`; and the `user_settings` table with all its DATA_MODEL §3a columns, one row per membership in v1 (plain_language here; BP-08 writes key remaps, BP-14 the LinkedIn fields). Backfill per DB-102: an existing workspace without a stage shows "Finish setup" and a blocker, never a default stage.
- Step 3 "Where you are": the three traction answers in SCREENS_SPEC §2 step 3 map one-to-one to pre-seed, seed and Series A+, with the STAGE_PLAYBOOKS §1 descriptions and "This sets your starting playbook. Change it any time."
- Sales-cycle question (<1 month / 1–3 / 3–6 / 6+ months) right after step 3; sets per-reason slip-flag defaults in stage_rules (is_judgment true, shown as "our estimate"; D168). Anchored on AG-15 C3's typical values (Ghosted 4 / 7 days, No Activity 7 / 14 days for short / long cycles); the in-between and 6+ values are our estimate:

  | Sales cycle | No dated next step for (days) | No meeting for (days) | Close date moved (times) |
  |---|---|---|---|
  | Under 1 month | 4 | 7 | 1 |
  | 1–3 months | 5 | 10 | 1 |
  | 3–6 months | 7 | 14 | 2 |
  | 6+ months | 10 | 21 | 2 |

  BP-18 raises the flags from these values; editing them is BP-27 (F-S6-08 editing is Should), so the stage-rules editor below does not show them.
- Step 5 "Time and pace": minutes per day (10 / 20 / 30), sends per day shown as "Starts at 10 a day and grows to at most 30" (limits enforced in BP-12a), weekly goal (meetings per week, or commitments per month at pre-seed; choices 1–10, default 3).
- Stage seeding: agent_configs v1, the 10-criterion rubric with required flags and freshness windows, stage_rules and the sequence template from STAGE_PLAYBOOKS, as seed data files checked against the doc by a test.
- Settings → Basics → Stage: switch with a "what will change" preview; new config version; history row. Editors for rubric criteria, required flags, windows, stage rules (the STAGE_PLAYBOOKS §7 decision rules; slip thresholds are BP-27's) and the sequence template; each save creates a new config version. Locked items are exactly the STAGE_PLAYBOOKS §9 "Locked" column.
- Plain-language mode (F-S9-09, D111): on by default when the traction answer is "No customers yet" or the product profile says services; switch in Settings → Basics; it swaps words through the BP-02 word list on every screen.
- First-run card "What the agent does / never does" and the reusable "AI can be wrong on facts" note (BP-08 places it in the queue).
- Blockers panel on Today listing unfinished setup items with status and one action (for example "Connect Gmail · Not done · Connect", "Add your Claude key · Not done · Add key", "Backups · Not verified · Fix").
Out (do NOT do): the "Keep or redraft for {stage}?" question (BP-09); queue sizing from minutes (BP-08); voice (BP-07).
Be ambitious inside the scope: a switch while a job is running (BP-03a job runner; BP-05a re-tests it with real research), an edit that conflicts with a locked rule, a founder who never finishes step 5.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-04b` row as failing tests; commit and tag `bp-04b-tests-first`. → Gate: all fail for the right reason.
2. Migrations for stage tables. → Gate: constraints and upgrade fixtures pass.
3. Step 3, sales-cycle question, stage seeding. → Gate: three stages give three different default sets matching STAGE_PLAYBOOKS.
4. Step 5 time and pace. → Gate: values stored; copy matches SCREENS_SPEC §2.
5. Stage switch with preview, versioning and history; editors; locked items. → Gate: switch and edit tests pass.
6. Plain-language mode. → Gate: words switch on every screen.
7. Agent card, queue note component, Blockers panel. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SETUP.stage.pick | Traction choices | Owner | Step 3 | Picks one, Continue | Sales-cycle question | Stage history row; config v1, rubric, rules, sequence template seeded | – |
| SETUP.cycle.pick | Sales-cycle choices | Owner | After step 3 | Picks one | Step 5 | sales_cycle + slip defaults in stage_rules | – |
| SETUP.pace.save | Minutes 10/20/30 + weekly goal + Continue | Owner | Step 5 | Picks and continues | Today (with remaining blockers) | time_budget_min, goal saved | – |
| SETTINGS.stage.switch | "Change stage" → preview → "Switch" | Owner | Settings → Basics | Picks a stage, reviews preview, presses Switch | New stage chip; preview list of what changed | New config version; history row; audit row | Cancel: nothing changes |
| SETTINGS.stage.cancel | "Cancel" on the stage-switch preview | Owner | Preview shown | Presses Cancel | Preview closes; stage unchanged | No change | – |
| SETTINGS.defaults.save | Save on each default editor (criteria, required, windows, rules, sequence template) | Owner | Editor open | Edits and saves | Saved state; Undo available | New config version; audit row | Locked rules: shown fixed, no input; invalid value: field message |
| SETTINGS.plain.toggle | "Plain language" switch | Owner | Settings → Basics | Turns it on or off | Every screen's words switch at once (for example "sequence" ↔ "follow-up emails"); status line "Saved" | Preference saved per user; audit row | – |
| SETUP.agentcard.ok | "Got it" on the agent card | Owner | First visit to Today | Presses Got it | Card closes, stays reachable from Help | Seen flag saved | – |
| HELP.agentcard | "What the agent does" in Help | Owner | Card dismissed earlier | Opens it from Help | The same card | None | – |
| BLOCKER.action | Each blocker's action ("Connect Gmail" …) | Owner | Blocker shown | Presses it | Status updates; status line announces | Per action; audit row | Action fails: plain reason and "Try again" |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the test workspace When each of the three stages is chosen Then the rubric criteria, required flags, windows, sequence template and decision rules differ per STAGE_PLAYBOOKS (F-S1-05).
- Given a workspace on seed When the founder switches to Series A+ Then a preview lists what changes, a new config version is created, the history keeps both stages, and existing records keep their config_version (F-S1-05).
- Given any customizable default When the founder edits it Then a new config version is saved; Given a locked rule Then it shows as fixed and cannot be changed (F-S1-05).
- Given the first run When the agent card shows Then it lists what the agent finds, drafts and prepares, and that it never sends without approval and never sends on LinkedIn (F-S1-07).
- Given each sales-cycle answer When saved Then the slip-flag defaults in stage_rules change accordingly (F-S1-13).
- Given the traction answer "No customers yet" When setup finishes Then plain-language mode is on and Today says "follow-up emails" instead of "sequence"; When the user turns it off in Settings Then the words switch back on every screen (F-S9-09).
- Given no Gmail, no Claude key and no verified backup Then the Blockers panel shows "Nothing can send yet" with each missing item (Gmail, Claude key, verified backup) and one working action each (GC-A7 shown; enforced in BP-12a).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-04b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-04b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 7/7 — pasted output.
- Bug-register rows for BP-04b (home + also) with a passing test: 100% — `bugs_for.py BP-04b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
- Time from sign-in to finished setup steps 2–5 as built so far (test user, URL path; step 1 is not in v1 and step 4, step 0, arrives in BP-05a): ≤5 minutes, our estimate — e2e timing.
- Stage defaults that differ from STAGE_PLAYBOOKS: 0 — seed-file test.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-04b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
