# BP-08: Daily review queue: the deck, verdicts, edits, time budget, stage variants
Serves: R2, R29, R30, R35 | Decisions: D79, D84, D89–D99, D108, D111, D115, D118 | Phase: P6 | Depends on: BP-07 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Nothing auto-sends: the queue only collects verdicts; approval itself is BP-09 and sending is BP-12a/BP-12b.
- Keyboard shortcuts act only on the card that has focus, never while typing, and can be turned off or remapped (WCAG 2.1.4); every shortcut has a visible button.
- The queue never holds more than today's cap allows or the founder's time budget fits.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §1 Today (Needs you, Agent asks, Review accounts deck, status strip), §4 Account card (the deck), §7 role variants, §8
- docs/design/DESIGN_V2.md §3 Today; docs/design/style-preview-v11.html (the deck); docs/design/UI_COPY.md §3–§4
- docs/design/FEATURES.md rows F-S3-06…F-S3-10, F-S3-13a, F-S3-19, F-S1-10, F-S1-07 (queue note)
- docs/spec/DATA_MODEL.md §3c (sequence_steps, review_actions), §3e (agent_questions), §6
- docs/design/DESIGN_BRIEF.md (a day's approvals ≤30 drafts in ≤10 min; whole session ≤20 min)
Feature IDs covered: F-S1-10, F-S3-06, F-S3-07, F-S3-08 (Must), F-S3-09, F-S3-10, F-S3-13a, F-S3-19. Guardrail IDs enforced: none (re-tests GC-A1 by keeping approval out of non-Owner paths).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-08`. Every printed row becomes a test, committed and tagged before the code. Key rows: UI-39, UI-41, UI-42 (shortcuts never fire while typing, never act twice on key repeat, always act on the focused card), UI-45 (focus moves to the next card when one leaves the deck), UI-52 (two tabs on the same card: the second gets "Already reviewed"), UI-04 (lists refresh after every verdict), UI-07 and UI-55 (Back and Forward keep deck position), DB-13, DB-14 (queue query fast on PGlite at 2,000 accounts), DB-20 (refreshes never show deleted rows), UI-87 (keyboard tests use real key events).
</bug_guards>

<objective>
A founder reviews a day's work in one calm list — accounts, drafts, replies and LinkedIn to send — in under 10 minutes for 30 drafts, with every decision one key or click away and nothing sent without their approval.
</objective>

<scope>
In:
- Migrations: review_actions (DATA_MODEL §3c) with constraints and an upgrade fixture (BP-01a); agent_questions comes from BP-03a and is re-tested here; shortcut on/off and key remaps are stored in BP-04b's `user_settings` (D174), adding a column only for what BP-04b did not create; if the table is missing when BP-08 starts, BP-08 creates it with every DATA_MODEL §3a column.
- Change notice (D174, UI-04, UI-52): the action wrapper publishes one notice per committed write on a single BroadcastChannel (`db:changed`, table + ids, no bodies); the deck and lists re-read the local database on it, and UI-52's "Already reviewed" listens to the same channel.
- Today page filled in the SCREENS_SPEC §1 order: header with stage chip and goal, Blockers, Since-you-left line, Needs you (4 cells), Agent asks (≤5 a day, each with a safe default that is never "send"), Review accounts deck, Deals that need attention (filled in BP-18), Last week (BP-19), status strip.
- The deck (F-S3-06, F-S3-19): one mixed list sorted by recommendation; account card per SCREENS_SPEC §4 with Decision panel, Why rows, All 10 criteria, Show sequence (full bodies, To line, Edit in place); HAX strip (last touch, last reply, last edit); stage variants (pre-seed "Required 3 of 3" and "What argues against"; seed per-contact rows and proof chips; Series A+ tier chip, multi-contact stack, buying group; regulated "Compliance not verified").
- Verdict buttons (F-S3-07) with visible labels and keys (A approve — wired in BP-09 —, E edit, S skip, L later, J/K move), remappable and switchable off in Settings; Skip one-tap reasons; Later with the peek; end state.
- Progress "12 of 20 reviewed" (F-S3-08 Must part).
- Inline edit with autosave; regenerate returns the item to "Needs review" (F-S3-09).
- Queue sizing (F-S3-10, F-S1-10): items weighted draft 20 s, reply 60 s, brief 120 s (our estimate) to fit the founder's minutes per day, capped by today's remaining send cap; generation throttled to what fits. The cap is read through one function, `sendCapLeftToday()` (D174): until BP-12a it returns the ramp start (10 per mailbox, GC-B3) minus today's sends rows; BP-12a points it at send_counters; tests inject it.
- Edit-rate log and the nudge when accept-as-is rises while edits fall over 2+ weeks (F-S3-13a).
- The "AI can be wrong on facts" note from BP-04b, placed in the queue (F-S1-07 re-test).
Out (do NOT do): approval, bulk approve and Undo (BP-09); sending (BP-12a/BP-12b); reply cards (BP-15); LinkedIn list (BP-14); time estimate "today ~12 min" (BP-24).
Be ambitious inside the scope: empty deck, one item, 30 items, a card that disappears while open, slow network, two tabs and 320 px.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-08` row as failing tests; commit and tag `bp-08-tests-first`. → Gate: all fail for the right reason.
2. Today page sections and status strip. → Gate: hidden-when-empty rules and "All clear" pass.
3. The deck, account card and stage variants. → Gate: each stage renders its variant on fixtures.
4. Verdict buttons, shortcut hook, Skip reasons, Later, end state, progress. → Gate: keyboard tests with real key events pass.
5. Inline edit, autosave, regenerate. → Gate: edits survive refresh.
6. Queue sizing and throttled generation. → Gate: never above the cap or the time budget.
7. Edit-rate nudge, queue note, role variants. → Gate: nudge fires on the test pattern.
8. Performance and accessibility. → Gate: 30-draft session fits the budget; axe, keyboard, 320 px pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| TODAY.needs.cell | Needs-you cell action (Review reply / Open list / Open prep / Review N) | Owner | Items exist | Presses it | Goes to that list | None | Empty: "All clear", no action |
| TODAY.ask.answer | Agent-ask buttons | Owner | Question shown | Taps an answer | Card closes; status line | Answer saved; agent continues; audit row | Expired: safe default applied (never send) |
| DECK.edit | "Edit" (E) | Owner | Card focused | Presses E or the button | Body editable in place | New body version on save; any approval voided | – |
| DECK.skip | "Skip" (S) → reason (wrong fit, bad timing, already talking, other) | Owner | Card focused | Picks a reason | Next card; status line | review_actions with reason; learning event | No reason: cannot skip |
| DECK.later | "Later" (L) | Owner | Card focused | Presses it | Next card; peek shows it later | Position saved | – |
| DECK.next / DECK.prev | J / K and arrows | Owner | Deck shown | Presses them | Focus moves between cards | None | Ends of deck: stays |
| DECK.sequence | "Show sequence" | Owner | Card shown | Expands | Every step with day, channel, subject; each expands to full body and To line | None | – |
| DECK.regenerate | "Regenerate" | Owner | Card shown | Presses it | New draft; "Needs review" | New version; approval voided | Over cost cap: refused with reason |
| SETTINGS.keys | Shortcut settings: on/off and remap | Owner | Settings → Keyboard | Changes a key or turns them off | Saved; Help lists the keys | user_settings key remaps | Conflict: "Already used for …" |
| QUEUE.nudge.ok | Edit-rate nudge "Got it" | Owner | Nudge shown | Presses it | Nudge closes for 2 weeks | Seen flag | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a mixed queue Then drafts, replies, briefs and LinkedIn items appear in one list sorted by recommendation, each draft shows the last touch / last reply / last edit strip, and nothing is sent by any action here (F-S3-06).
- Given each verdict key When pressed with the deck focused Then the matching visible button's action runs; Given focus in the editor When "a" is typed Then no verdict fires; Given shortcuts turned off Then keys do nothing (F-S3-07, UI-39).
- Given a held-down key Then exactly one card is acted on (UI-41).
- Given 20 items When 12 verdicts are given Then the bar reads "12 of 20 reviewed" (F-S3-08).
- Given 3 cards When card 1 gets a verdict Then the deck shows 2 cards with no reload, in this tab and in a second tab (UI-04: the database worker's change notice, not a page revalidation).
- Given a regenerated draft Then it returns to "Needs review" (F-S3-09).
- Given a cap of 10 sends left and a 10-minute budget When the queue is built Then it never holds more than fits both (F-S3-10, F-S1-10).
- Given accept-as-is rising and edits falling over 2+ weeks of review_actions Then the nudge fires (F-S3-13a).
- Given pre-seed, seed and Series A+ fixtures Then each card renders its stage variant, and a regulated workspace shows "Compliance not verified" (F-S3-19).
- Given the queue Then the "AI can be wrong on facts" note is visible (F-S1-07).
- Given the same card open in two tabs When reviewed in one Then the other shows "Already reviewed" and acts on nothing (UI-52).
- Given 30 drafts When the e2e script reviews them end to end Then it needs at most 2 actions per draft and each card renders in under 200 ms; the ≤10-minute target (DESIGN_BRIEF) is measured in founder tests.
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-08-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-08 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 12/12 — pasted output.
- Bug-register rows for BP-08 (home + also) with a passing test: 100% — `bugs_for.py BP-08 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-08-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
