# BP-04b build log
> Purpose: build record for BP-04b · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit | Tests | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-04b | 2026-12-07 | fd6df8c on `tests-ahead/bp-04b` (tests-ahead draft; untagged because the cloud blocks tag pushes, D304 precedent; the builder tags it `bp-04b-tests-first` or `-r2` when it takes the branch) | DRAFT — not built. All new tests fail for the expected reason: `@/lib/stage/{seed,actions,config,setup-steps}`, `@/lib/setup/{blockers,agent-card}`, `@/lib/ui/plain-language` and the BP-04b migrations do not exist yet; e2e imports `dbQuery` from `tests/e2e/_support.ts`, which BP-03d / BP-03e add | `pnpm exec vitest run tests/acceptance/bp-04b-* tests/unit/contracts/stage-config.real.test.ts`: 6 files fail (5 "Cannot find package @/lib/stage/…", migrations file 8 of 8 assertions fail on missing tables); `python3 scripts/bugs_for.py BP-04b`: 0 home, 0 re-test rows | Builder notes below |

## Notes for the builder (tests-ahead lane)
- Module API the tests fix: `src/lib/stage/seed.ts` (`STAGE_SEEDS[stage]` = criteria, sequenceTemplate {contacts?, steps}, decisionRules {key: {value, isJudgment}}, budgets {search, fetch}; `LOCKED` area → STAGE_PLAYBOOKS §9 text; `LOCKED_KEYS`); `src/lib/stage/actions.ts` (`pickTraction`, `pickSalesCycle`, `savePace`, `previewSwitch`, `switchStage`, `saveDefaults`, `undoDefaults`, `setPlainLanguage`, `markAgentCardSeen`, each `(db, ctx, {…, idempotencyId})` returning the action wrapper's result); `src/lib/stage/config.ts` (`readActiveConfig`, `readStageRules`, `createStageConfigReader` = CT-1 real module); `src/lib/stage/setup-steps.ts` (`registerStageSteps(registry, db)`: stage 30, cycle 35, pace 50); `src/lib/setup/blockers.ts` (`listBlockers`); `src/lib/setup/agent-card.ts` (`AGENT_CARD`, `AI_WRONG_NOTE`); `src/lib/ui/plain-language.ts` (`readPlainLanguage`).
- Value names the tests fix: traction `no_customers` / `customers_1_30` / `repeatable`; cycle `lt_1m` / `1_3m` / `3_6m` / `6m_plus`; slip keys `slip_no_next_step_days`, `slip_no_meeting_days`, `slip_close_date_moves`; decision-rule keys in `tests/support/stage.ts` `DOC_DECISION_RULES` (BP-05b reads `reframe_after_accounts`, D171). BP-04a's product profile is read as `product_profile->>'offering_kind'` (D167); if BP-04a names it differently, align one side and record a D# from D350–D359.
- E2E config flags the app must honour (never in production): `setup: "company_done" | "complete"`, `stage`, `agentCardSeen`, `claudeKey`, `backupVerified`; routes `/setup`, `/settings` (Basics section), `/` (Today).
- When BP-05a adds step 0 (order 40) between the cycle question and step 5, BP-05a updates the setup e2e path (its step 0 sits between them).
- Spec-tag rail fix on 2026-12-07 (D350): tag paths and notes made verbatim; tests-first assertions unchanged. Builder: take the branch tip, not only fd6df8c.

## Merged to main (D241)

| BP | Date | Tests-first commit | Result | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-04b | 2026-12-17 | see rows above | **PASS**: merged to main; all its tests run on main (no needsProvider exclusion left) | main CI run 49943412606 at 3c96abd green on all rungs incl. 3-browser e2e; `bugs_for.py BP-04b --check` all Tier 1 bug tests exist | none |
