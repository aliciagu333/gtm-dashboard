# BP-27: Kit and pipeline extras: later-stage kits, enterprise packs, slip-threshold editing, stage artifacts, ask the kit, win/loss, stage patterns
Serves: R21, R32, R36 | Decisions: D87, D99, D110, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-26 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every kit answer and artifact cites its sources; consent scripts and mutual action plans are drafts for the founder, never sent by the app.
- Win/loss answers feed ICP criteria and the objection log only after the founder confirms them.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md stages 3–8 and CLOSING_PLAYBOOK.md
- docs/design/FEATURES.md rows F-S6-01, F-S6-05, F-S6-08, F-S6-11, F-S6-12, F-S6-16, F-S6-17; docs/design/STAGE_PLAYBOOKS.md §6–§7
Feature IDs covered: F-S6-01 (Should: later stages), F-S6-05, F-S6-08 (Should: editing), F-S6-11, F-S6-12, F-S6-16, F-S6-17. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-27`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The founder is prepared for every stage through close — security reviews, pilots, proposals, negotiation — and the system learns from every decision.
</objective>

<scope>
In:
- Kits for technical/security review, pilot or design partner, proposal and pricing, negotiation, procurement and legal, close (F-S6-01 Should part), per MEETING_KIT_SPEC.
- Enterprise packs (F-S6-05): security and procurement objections, stakeholder map, included in stage 3 and 7 kits.
- Slip-threshold editing by the Owner (F-S6-08 Should part).
- Stage artifacts (F-S6-11): mutual action plan, "what an AI will tell them about us" with rebuttals, consent script, lookalike accounts fed back to prospecting; each linked from its stage kit.
- Ask the kit (F-S6-12): questions answered with cited sources only.
- Win/loss call prompt (F-S6-16): a 15-minute call within 30 days of each decision, 5 questions; answers feed ICP criteria and the objection log after confirmation.
- Stage-pattern tracker (F-S6-17): flags "4 of 5 deals share these stages — write the playbook / consider a first sales hire".
Out (do NOT do): call recording (BP-30); rehearsal mode (BP-30).
Be ambitious inside the scope: a question the sources can't answer, a deal that skips stages, and a win/loss call the founder skips.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-27` row; commit and tag `bp-27-tests-first`. → Gate: all fail for the right reason.
2. Later-stage kits and enterprise packs. → Gate: every section filled or "no history yet".
3. Threshold editing and artifacts. → Gate: each artifact linked from its kit.
4. Ask the kit. → Gate: every answer cites a source or says it can't answer.
5. Win/loss prompt and stage-pattern tracker. → Gate: both fire on test data.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| KIT.ask | "Ask the kit" box | Owner | Kit open | Asks a question | Answer with source links, or "I can't answer that from your sources" | Run row | Over the cost cap: refused with reason |
| ART.open | Artifact links (MAP, AI-perception, consent script, lookalikes) | Same | Stage kit | Opens one | Artifact view; drafts are editable | Edits saved | – |
| LOOKALIKE.send | "Add lookalikes to research" | Owner | Lookalike artifact | Confirms | Accounts queued for research | Research run with estimate | Cost cap: refused with reason |
| SLIP.edit | Slip thresholds editor | Owner | Settings → Pipeline | Edits and saves | Applied | stage_rules; audit row | Invalid: field message |
| WINLOSS.answer | Win/loss answers + "Confirm" or "Skip" | Owner | Deal closed | Answers or skips | Record shows on the deal | Confirmed answers feed criteria and objection log; audit row | – |
| PATTERN.ack | Stage-pattern flag actions | Owner | Flag shown | Picks "Write the playbook" or "Dismiss" | Next step or closed | Saved | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given stage 3 and stage 7 meetings Then their kits include the enterprise pack (F-S6-05) and every later-stage kit section is filled or says "No history yet" (F-S6-01).
- Given each artifact Then it is linked from its stage kit (F-S6-11).
- Given any Ask-the-kit answer Then it links at least one source or says it can't answer (F-S6-12).
- Given every closed deal Then it shows a win/loss record or "skipped" (F-S6-16).
- Given 4 of 5 deals sharing stages Then the stage-pattern flag appears (F-S6-17).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-27-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-27 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 5/5 — pasted output.
- Bug-register rows for BP-27 (home + also) with a passing test: 100% — `bugs_for.py BP-27 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-27-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
