# BP-27: Kit and pipeline extras: later-stage kits, enterprise packs, slip-threshold editing, stage artifacts, ask the kit, win/loss, stage patterns
Serves: R21, R32, R36 | Decisions: D87, D99, D110, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-26 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every kit answer and artifact cites its sources; consent scripts and mutual action plans are drafts for the founder, never sent by the app.
- Win/loss answers feed ICP criteria and the objection log only after the founder confirms them.
- Ask-the-kit answers come only from typed, already-quarantined facts (claims, kit content, confirmed outcomes), never from raw page or reply text, and a model call never holds a send tool (AI-73).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md stages 3–9 and CLOSING_PLAYBOOK.md
- docs/design/FEATURES.md rows F-S6-01, F-S6-05, F-S6-08, F-S6-11, F-S6-12, F-S6-16, F-S6-17; docs/design/STAGE_PLAYBOOKS.md §6–§7
Pre-flight D600–D604 (this prompt's plan fixes). Feature IDs covered: F-S6-01 (Should: later stages), F-S6-05, F-S6-08 (Should: editing), F-S6-11, F-S6-12, F-S6-16, F-S6-17. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-27`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
The founder is prepared for every stage through close — security reviews, pilots, proposals, negotiation — and the system learns from every decision.
</objective>

<scope>
In:
- Migrations (D600; the objection log, win/loss records and stage patterns have no table in DATA_MODEL or an earlier prompt), each with constraints and an upgrade fixture (BP-01a): `objections` (account_id, deal_id, text, source meeting_outcome / winloss, confirmed_at, counted as "seen N times"), `winloss_records` (deal_id, status pending / answered / confirmed / skipped, five answers, due_at = decision + 30 days, answered_at), `kit_questions` (kit_id, question, answer claim refs, run_id), `stage_pattern_flags` (pattern, deals, status shown / acted / dismissed); `meeting_kits.stage` takes the nine MEETING_KIT_SPEC keys (discovery, demo, technical_security, pilot, proposal, negotiation, procurement_legal, close, handoff) while `deals.stage` keeps its six board values, with the mapping in one code table (D601). BP-17's outcome card already stores objections: this prompt reads them and does not add a second capture.
- Kits for technical/security review, pilot or design partner, proposal and pricing, negotiation, procurement and legal, close, and handoff (F-S6-01 Should: "pilot through handoff"), per MEETING_KIT_SPEC stages 3–9; the founder picks the next meeting's kit stage on the meeting (default: the stage after the last confirmed outcome).
- Enterprise packs (F-S6-05): security and procurement objections, stakeholder map, included in the technical/security (3) and procurement/legal (7) kits, for enterprise sellers only.
- Slip-threshold editing by the Owner (F-S6-08 Should) on top of BP-04b's per-cycle defaults and BP-18's flags: whole days, 1–90 for the no-meeting window and 1–5 for close-date moves (our estimate, shown as such); a "Reset to defaults" control; saving recomputes flags from the stored deals without changing them.
- Stage artifacts (F-S6-11): mutual action plan, "what an AI will tell them about us" with rebuttals, consent script, lookalike accounts fed back to prospecting; each linked from its stage kit. The consent script's state list is a dated reference file with its source and "check current law", never legal advice; lookalikes enter as `universe` accounts through BP-25's insert path (dedupe by domain, `is_suppressed()` first) and are researched only after the founder confirms the estimate (BP-03d).
- Ask the kit (F-S6-12): answers built from typed facts with source links, or "I can't answer that from your sources"; each question is a run under the cost cap and refused with the reason when over it.
- Win/loss call prompt (F-S6-16): shown on the deal at decision, again at day 14, auto-marked "skipped" at day 30 (evaluated when the app opens, so a laptop closed for a month shows "skipped" at the next open); 5 questions; confirmed answers add objection rows and a suggested ICP change that the Owner applies through BP-04b's rubric editor as a new config version (never edits criteria silently).
- Stage-pattern tracker (F-S6-17): the flag appears when at least 4 of the last 5 decided deals with confirmed outcomes passed through the same ordered kit stages; text by workspace stage: seed "write the playbook" (STAGE_PLAYBOOKS exit signal), Series A+ "consider a first sales hire"; nothing at pre-seed (D602).
Out (do NOT do): call recording (BP-30); rehearsal mode (BP-30); sending any artifact (they are drafts for the founder).
Be ambitious inside the scope: a question the sources can't answer, a deal that skips stages, a win/loss call the founder skips, a laptop closed past day 30, an enterprise pack with no history yet, and a threshold edited to an invalid value.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-27` row; commit and tag `bp-27-tests-first`. → Gate: all fail for the right reason.
2. Migrations, stage-key mapping and upgrade fixtures. → Gate: constraints and fixtures pass.
3. Later-stage kits and enterprise packs. → Gate: every section filled or "No history yet".
4. Threshold editing and artifacts. → Gate: each artifact linked from its kit.
5. Ask the kit. → Gate: every answer cites a source or says it can't answer.
6. Win/loss prompt and stage-pattern tracker. → Gate: both fire on test data, including the day-30 skip.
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
| SLIP.reset | "Reset to defaults" | Owner | Settings → Pipeline | Presses it | Defaults for the sales cycle shown | stage_rules reset; audit row | – |
| WINLOSS.icp | "Apply to ICP" on a confirmed answer | Owner | Confirmed answer with a suggestion | Presses it | Opens BP-04b's rubric editor with the change filled in | New config version only after the Owner saves there | – |
| PATTERN.ack | Stage-pattern flag actions | Owner | Flag shown | Picks "Write the playbook" or "Dismiss" | Next step or closed | Saved | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given stage 3 and stage 7 meetings (technical/security, procurement/legal) of an enterprise seller Then their kits include the enterprise pack (F-S6-05), and every later-stage kit, handoff included, has every section filled or says "No history yet" (F-S6-01).
- Given each artifact Then it is linked from its stage kit, the consent script shows its source and date, and lookalikes enter as universe accounts only after the estimate is confirmed (F-S6-11).
- Given any Ask-the-kit answer Then it links at least one source or says it can't answer, and a question over the cost cap is refused with the reason (F-S6-12).
- Given every closed deal Then it shows a win/loss record or "skipped", including after the app was closed for more than 30 days; Given a confirmed answer Then it adds objection rows once and never edits criteria without the Owner's save (F-S6-16).
- Given 4 of the last 5 decided deals sharing the same ordered stages Then the flag appears with the text for the workspace's stage, and not at pre-seed (F-S6-17).
- Given an edited slip threshold Then the flags recompute from the stored deals and an invalid value is refused with a field message (F-S6-08).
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
- Acceptance tests passed: 6/6 — pasted output.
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
