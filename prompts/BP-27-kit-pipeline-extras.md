# BP-27: Kit and pipeline extras: later-stage kits, enterprise packs, slip-threshold editing, stage artifacts, ask the kit, win/loss, stage patterns
Serves: R21, R32, R36 | Decisions: D87, D99, D110, D118, D600–D604, lean mode (D605) | Phase: P6b | Depends on: BP-26 (passing)
Recommended effort: medium. Tier 2 except the cost cap and the no-send-tool rule on ask-the-kit.
Status: approved; rewritten lean 2026-12-07 (D605). Rare cases in docs/HARDENING_BACKLOG.md (section BP-27).

Feature IDs covered: F-S6-01 (Should: later stages), F-S6-05, F-S6-08 (Should: editing), F-S6-11, F-S6-12, F-S6-16, F-S6-17.

<objective>
The founder is prepared for every stage through close (security review, pilot, proposal, negotiation) and the system learns from every decision.

</objective>

## Tier 1 rules this touches (verbatim)
- Ask-the-kit answers come only from typed, already-quarantined facts (claims, kit content, confirmed outcomes), never raw page or reply text, and a model call never holds a send tool (AI-73). Each question is a run under the daily cost cap and is refused with the reason when over it.
- Every kit answer and artifact cites its sources. Consent scripts, mutual action plans and every artifact are drafts for the founder, never sent by the app. Lookalikes enter as `universe` accounts only through BP-25's insert path (dedupe by domain, `is_suppressed()` first) and are researched only after the founder confirms the estimate.
- Win/loss answers feed ICP criteria and the objection log only after the founder confirms; criteria change only when the Owner saves in BP-04b's rubric editor.
- v1 has one founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map so BP-32 only switches them on.

## Must work
1. Migrations (D600), each with constraints and an upgrade fixture: `objections` (account_id, deal_id, text, source meeting_outcome / winloss, confirmed_at, "seen N times"); `winloss_records` (deal_id, status pending/answered/confirmed/skipped, five answers, due_at = decision + 30 days, answered_at); `kit_questions` (kit_id, question, answer claim refs, run_id); `stage_pattern_flags` (pattern, deals, status shown/acted/dismissed). `meeting_kits.stage` takes the nine MEETING_KIT_SPEC keys (discovery, demo, technical_security, pilot, proposal, negotiation, procurement_legal, close, handoff) while `deals.stage` keeps its six board values, mapped in one code table (D601). BP-17's outcome card already stores objections: read them, add no second capture.
2. Kits for technical/security, pilot or design partner, proposal and pricing, negotiation, procurement and legal, close, handoff (MEETING_KIT_SPEC stages 3–9); the founder picks the next meeting's stage (default: the stage after the last confirmed outcome). Every section is filled or says "No history yet".
3. Enterprise packs (security and procurement objections, stakeholder map) in kit stages 3 and 7, enterprise sellers only.
4. Slip-threshold editing (Owner): whole days, 1–90 for the no-meeting window and 1–5 for close-date moves (shown as our estimate), "Reset to defaults"; saving recomputes flags from stored deals without changing them; invalid values get a field message.
5. Stage artifacts linked from their stage kit: mutual action plan, "what an AI will tell them about us" with rebuttals, consent script (state list is a dated reference with source and "check current law", never legal advice), lookalike accounts.
6. Ask the kit: answer with source links or "I can't answer that from your sources".
7. Win/loss call prompt: shown on the deal at decision and day 14, auto-marked "skipped" at day 30 (evaluated when the app opens, so a laptop closed for a month shows "skipped" next open); 5 questions; confirmed answers add objection rows once and a suggested ICP change opened in BP-04b's rubric editor.
8. Stage-pattern flag when at least 4 of the last 5 decided deals with confirmed outcomes passed the same ordered kit stages: seed "write the playbook" (STAGE_PLAYBOOKS exit signal), Series A+ "consider a first sales hire", nothing at pre-seed (D602).

<bug_guards>
Run `python3 scripts/bugs_for.py BP-27` (prints only this prompt's rows). Tier 1 rows each become a test, committed before the code; Tier 2 rows are a reviewer checklist, not tests (D197).
</bug_guards>

<acceptance_tests>
Tier 1 (tests first, hash in docs/build-log/BP-27.md):
- Ask-the-kit answers cite at least one typed source or say it can't answer; a question over the cost cap is refused with the reason; no send tool is reachable from the model call (AI-73).
- Lookalikes enter as universe accounts only after the estimate is confirmed and a suppressed domain is skipped; no artifact is ever sent.

Tier 2 (with the code; no tag, no per-control e2e):
- Stage 3 and 7 kits of an enterprise seller include the enterprise pack; every later-stage kit, handoff included, has every section filled or "No history yet".
- Each artifact is linked from its kit; the consent script shows its source and date.
- Every closed deal shows a win/loss record or "skipped", also after the app was closed for over 30 days; a confirmed answer adds objection rows once and never edits criteria without the Owner's save.
- The stage-pattern flag appears with text for the workspace stage and not at pre-seed.
- An edited slip threshold recomputes flags from stored deals; invalid values are refused with a field message.
Extend the founder-journey e2e with the outcome-to-win/loss step.
</acceptance_tests>

## Registry note
New control prefixes (KIT, ART, SLIP, WINLOSS, PATTERN) fail closed to Tier 1. Register them in `tier2Patterns` with a D# from D605–D609, except KIT.ask and LOOKALIKE.send (cost and research spend), which stay Tier 1 with a registry row and @ctl e2e.

## Out of scope
Call recording and rehearsal mode (BP-30); sending any artifact; extreme cases in HARDENING_BACKLOG (deal that skips stages, enterprise pack with no history, and similar).

<checks>
`python3 scripts/bugs_for.py BP-27` prints only this prompt's rows (Tier 1 need tests, Tier 2 are a review checklist). `pnpm verify:fast` while building, `pnpm verify:full` once before the PR, CI runs the 3-browser e2e. Tokens from tokens.css only; UI_COPY checklist; axe 0 violations. Record log, D# and issues in docs/build-log/BP-27.md. Resolve failures yourself (docs/STANDARDS.md §6).
</checks>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 approaches, then a fallback that still meets the requirement) and record a D# from your block. Never weaken a safety rule (GUARDRAILS_CODE) or remove a check. If a test or rail is wrong against the specs, fix it with evidence and record why (D140).
</on_failure>
