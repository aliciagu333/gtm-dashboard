# Dependency audit: contract-first build order
> Purpose: what each remaining build prompt really needs from earlier ones, the contract-first DAG that decides when a prompt may start and when it may merge, and the contracts that let prompts build in parallel · Load: warm (when planning lanes or starting a prompt) · Updated: 2026-12-07 (D184, D203 contracts wave) · Format: STANDARDS.md §1

## In plain words (for Alicia)
- Before, every prompt waited for the one before it to be finished. Most of those waits were only the order on paper, not a real need.
- Now each prompt has two moments: **when it may start** and **when it may merge**. A builder can start as soon as the pieces it builds against exist, even if only as an agreed "contract" (the names and shapes of what an earlier prompt will provide, with a stand-in for testing). It still merges only after the earlier prompts it really uses are finished, so every check runs against the real code.
- The first contracts (web research, the safety filter for web text, the setup steps, the stage settings, the opt-out list) are in this change. They let research, onboarding and the research engine be built side by side instead of one after another.
- Nothing about what gets built or how it is checked changes: same prompts, same tests, same gates. Only the order and the overlap change.

## Contracts wave CT-W (D203, 2026-12-07): read this first
This supersedes the start and merge rules below wherever they differ.
- **Start:** every remaining prompt (BP-03c to BP-33) starts as soon as CT-W is on main (`starts_after: ["CT-W"]`).
- **Merge:** a prompt waits only for its schema gates (`merges_after`): the owners of tables its migration alters or references that are not merged yet. `src/lib/contracts/migration-plan.ts` is the source; `tests/unit/contracts/migration-plan.test.ts` derives and checks the list. Tests that need another prompt's real code (`post_merge_needs`) run post-merge on main, never block the PR (FINISH-TODAY item 4).
- **Migration numbers:** each prompt owns a fixed block (BP-03c v9, BP-04a v10, BP-04b v11, BP-05a v12 as on bp-05a, then 3 per prompt from v13 in build order: BP-05b 13-15, BP-06 16-18, BP-07 19-21, BP-08 22-24, BP-09 25-27, BP-10 28-30, BP-11 31-33, BP-12a 34-36, BP-12b 37-39, BP-13 40-42, BP-13b 43-45, BP-14 46-48, BP-15 49-51, BP-16 52-54, BP-17 55-57, BP-18 58-60, BP-19 61-63, BP-20 64-66, BP-23 67-69, BP-24 70-72, BP-25 73-75, BP-26 76-78, BP-27 79-81, BP-28 82-84, BP-29 85-87, BP-30 88-90, BP-31 91-93, BP-32 94-96, BP-33 97-99). Use your block's first number; never renumber. A table the plan lacks is added to the plan in your PR.
- **Seams:** call `provider("<name>")` from `src/lib/contracts/providers.ts`, never another prompt's real module. Until the home registers its module in `providers-real.ts`, the default fails closed. A home prompt adds its `provide(...)` line and `tests/unit/contracts/<name>.real.test.ts` (the fake's suite run on the real module).
- **Routes and screen slots:** `src/lib/contracts/routes.ts` (pages, rail item, Today sections, `/settings?section=` ids). **Enums:** `src/lib/contracts/enums.ts` (DATA_MODEL §2).

## How to use it (rules, D184)
1. **Start rule.** A builder may start a prompt once every item in its `starts_after` (in `docs/build_queue.json`, and the table below) is on main: a contract wave (CT-n) merged, or a prompt logged passing. Up to 3 builders run at once (speed push, 2026-12-06); when more prompts are startable than slots, a P6a (core) prompt always wins over a P6b/P6c/P6d one (D185, beta-ready first), and among equals the one earliest in the table's order (the critical path).
2. **Merge rule.** A prompt merges only when every prompt in its `merges_after` is passing and merged, and `pnpm verify:full` plus all 4 CI checks are green on the branch after `git merge origin/main` (never a rebase or force-push). Building early never skips a gate: acceptance, bug and e2e tests that need a provider's real code are written in the tests-first commit and stay red until that provider merges.
3. **Building against a contract.** Before the provider merges, unit tests use the fakes in `tests/support/contracts/`. Import the contract's types from `src/lib/contracts/<file>.ts`; never redefine them. When the provider merges, merge main and switch to the real module.
4. **Home prompt duty.** The prompt that builds a contract's real module adds `tests/unit/contracts/<name>.real.test.ts`, which runs the same conformance suite against the real code, in its tests-first commit. `tests/unit/contracts/registry.test.ts` fails once a real module file exists, or the home prompt is logged passing, without it.
5. **Changing a contract.** A contract file or suite changes only with a D#, in the home prompt's PR or a contracts PR, and the reason is a spec, not a consumer's convenience. Open consumer branches merge main and adapt.
6. The older rules for any two branches in flight still apply (below: migration numbers, bookkeeping files, the owner-sealed mutation scope, bug-test homes, one owner per branch).

## Contract-first DAG (remaining prompts)
"Starts after" = what must be on main before a builder begins. "Merges after" = prompts that must be passing and merged first (with everything they in turn merged after). Rows are in critical-path order. Prompt numbers drop the "BP-" prefix.

| BP | Starts after | Merges after | Needs from earlier prompts (tables · modules · interfaces) |
|---|---|---|---|
| BP-03d | now (building) | 03a | 03a model client, job queue, agent_runs → makes cost_ledger, `reserve`/`settle` |
| BP-03e | now (building) | 01b, 03a | 01b sign-in token, sending lock, action wrapper; 03a jobs → makes mailboxes, sends, reply_checks, replies, reply_bodies, DNS helper |
| BP-03b | now (tests ready) | 03d | 03d `reserve`/`settle` (injected), 03a client/runlog → makes sources, evidence_claims, quote checker · **home of CT-1 research** |
| BP-03c | CT-1 | 03b | research client + `SourceReader` (CT-1 research), quote checker, sources/evidence_claims (03b) → adds sources.signal, injection_suspected, evidence_claims.field · **home of CT-1 qx** |
| BP-04a | CT-1 | 03c | workspaces, memberships (01a/01b), action wrapper (01b), `ResearchClient.fetch(url, {userGiven})` (CT-1 research), `Quarantine.extract` (CT-1 qx) · **home of CT-1 setup-steps** |
| BP-04b | CT-1 | 04a, 03e | `SetupStepRegistry` (CT-1 setup-steps), Gmail connected state (03e), key state (03a), backup state (01b) → makes workspace_stage_history, agent_configs, icp_rubrics, icp_criteria, stage_rules · **home of CT-1 stage-config** |
| BP-05a | CT-1, 03b, 03e | 04b, 03c | `StageConfigReader` (CT-1), step-0 step (CT-1 setup-steps), QX (CT-1), research client (CT-1), sources/evidence_claims tables (03b), sends/replies tables (03e), cost (03d), agent questions (03a) → makes accounts, people, criterion_checks, account_fit, … · **home of CT-1 suppression-check** |
| BP-05b | 05a | 05a | segments, accounts, account_fit, criterion_checks (05a); stage config (CT-1); 03d estimate |
| BP-06 | 05a | 05b, 03e | people, accounts, criterion_checks (05a); evidence_claims, sources (03b); QX; DNS helper (03e) → makes events, proof_items, account_hypotheses |
| BP-07 | 06 | 06 | account_hypotheses, Why rows, evidence cards (06); people (05a); replies trigger, Sent folder (03e); stage config (CT-1); suppression check (CT-1) |
| BP-08 | 07 | 07 | sequences, sequence_steps, message_bodies (07); agent_questions (03a); stage config (CT-1) |
| BP-09 | 08 | 08 | review_actions, deck (08); 03e adapter (email to self) |
| BP-09b | 03d, 03e | 03d, 03e | 03d cost rows (JOB-43 re-test), 03e send sessions (status flag poll) → makes status.json flag · home of CT-2 operator-status |
| BP-10 | 09 | 09 | every agent through 09 (research → draft → review → approve) |
| BP-11 | 07, CT-2 | 09 | approved items (CT-2 approvals-read, home 09), footer (07), people.region + suppression table (05a), wizard (CT-1), DNS helper + reply check (03e) · **home of CT-1 suppression-write**, CT-2 legal-identity-read |
| BP-12a | 09, CT-2 | 11, 09b | operator flag (CT-2, home 09b), approval hash (CT-2, home 09), legal identity (CT-2, home 11), outbox (03e), suppression (CT-1) |
| BP-12b | 12a | 12a | canSend, counters (12a); sequences (07); footer line (11) |
| BP-13 | 12b | 12b | scheduled steps (12b); suppress() (11); is_suppressed() (05a) |
| BP-13b | 13 | 13 | suppression survives restore (13); backups (01b); send path (03e) |
| BP-14 | 13 | 13 | cancellation of to_paste steps (13); same stops as canSend (12a/12b) |
| BP-16 | 13 | 13 | Gmail check (03e), wizard (CT-1), sequence stop (07/12b, GC-C3 homed 13) |
| BP-15 | 14 | 14 | "They replied" (14), suppress() (13), gate + send path (12a/12b), QX (03c), notifications (09) |
| BP-17 | 16 | 16 | meetings (16), notifications (09), QX (03c) |
| BP-18 | 17 | 17 | deals (17), proof_items (06), stage_rules (04b) |
| BP-19 | 18 | 18, 15 | events (06), deals (18), reply intents (15) · home of CT-3 learning-canary |
| BP-20 | 15, 17, CT-3 | 19 | agents from 03c, 05a, 07, 15, 17; canary + rollback (CT-3, home 19) |
| BP-23 | 19 | 19, 13b | notifications (09), every P6a table, re-tests SEC-35 (19) and DB-101 (13b) |
| BP-24 | 23 | 23 | every P6a screen (sample data) |
| BP-25 | 23 | 23 | research area (05a/06) |
| BP-26 | 23 | 23 | mail adapter (03e), gate (12a), reply flows (15), meetings (16) |
| BP-27 | 23 | 23 | kits (17), pipeline (18) |
| BP-28 | 23 | 23 | learning (19), regression suite (20) |
| BP-29 | 24, 25 | 24, 25 | lists changed by 24 and 25; notification prefs (23) |
| BP-30 | 25, 27 | 25, 27 | consent script (27), evidence (25) |
| BP-31 | 23 | 23 | sign-in (01b), privacy page (09b), data location (23) |
| BP-32 | 24, 25, 26, 27, 28, 29, 30, 31 | 24, 25, 26, 27, 28, 29, 30, 31 | every feature |
| BP-33 | 32 | 32 | shared-Drive design (32) |

**Beta-ready (D185, docs/BUILD_PLAN.md):** every row from 03d to 23 is P6a (core); beta-ready is reached when the last of them merges and staging, the founder-day rung, the 3-browser founder journey and the beta founder kit are green. Rows 24–33 (P6b, P6c, P6d) fill spare slots only and continue after beta-ready.

**Critical path (merge chain):** 03d → 03b → 03c → 04a → 04b → 05a → 05b → 06 → 07 → 08 → 09 → 11 → 12a → 12b → 13 → 14 → 15 → 19 → 20 → 23 → P6b extras → 32 → 33, with 13 → 16 → 17 → 18 → 19 as a second branch into 19. Off the critical path, built in spare slots: 03e, 09b, 10, 13b, 16–18 beside 14–15, and the P6b extras 2–3 at a time.

**What changes from the old chain:** 03b builds now beside 03d. 03c, 04a and 04b build on CT-1 while 03b and 03c are still in progress. 05a starts once 03b and 03e merge, beside 04a/04b. 06 builds beside 05b. 09b, 10 and 13b leave the chain. 11 and 12a build on CT-2 while 08–09 are in progress. 16 and 17 build beside 14 and 15. 20 builds on CT-3 beside 18–19; 23 beside 20.

## Contracts
A contract is the agreed shape of what one prompt provides to later ones: TypeScript types in `src/lib/contracts/`, an in-memory fake and a conformance suite in `tests/support/contracts/`, and a test running the suite on the fake in `tests/unit/contracts/`. No migrations and no feature code: each table is still created by its home prompt, which keeps its tests-first proof.

| Wave | Lands | Contract | Home (real module) | Consumers |
|---|---|---|---|---|
| CT-1 | this PR (D184) | research: `ResearchClient` (search with maxUses and dropped count, allowUserUrl, fetch), `SourceReader` (a small reader BP-03b adds over its store), page outcomes, refusal reasons | BP-03b (`src/lib/research/client.ts`, `store.ts`) | 03c, 04a, 05a, 06, 25 |
| CT-1 | this PR | qx: `Quarantine.extract`, `QxOutput`, the AGENTS §1 field sets as data (`QX_FIELD_SETS`) | BP-03c (`src/lib/compliance/qx.ts`) | 04a, 05a, 06, 15, 17, 20, 30 |
| CT-1 | this PR | setup-steps: `SetupStepRegistry` (register, steps, resumeAt from saved data) | BP-04a (`src/lib/setup/registry.ts`) | 04b, 05a, 11, 16 |
| CT-1 | this PR | stage-config: `StageConfigReader.active` → 10 criteria, required, freshness, AGENTS §4 budgets | BP-04b (`src/lib/stage/config.ts`) | 05a, 05b, 07, 08, 18, 19 |
| CT-1 | this PR | suppression-check: `isSuppressed` (raw email/domain in, hashing inside) | BP-05a (`src/lib/suppression/check.ts`) | 07, 11, 12a, 13, 14, 15, 25, 26 |
| CT-1 | this PR | suppression-write: `suppress` (add-only, no remove) | BP-11 (`src/lib/suppression/suppress.ts`) | 13, 14, 15 |
| CT-W | contracts wave PR (D203; supersedes CT-2 and CT-3) | approvals-read, send-gate, legal-identity-read, notify-founder, events-append, draft-input, proof-policy, meetings-read, deals-read, reply-intents, learning-canary (operator-status needs none: BP-09b is merged) | 09, 12a, 07, 09, 06, 06, 06, 16, 17, 15, 19 | see `src/lib/contracts/registry.ts` |

CT-2 and CT-3 are landed by a contracts PR from this lane (or the coordinator's choice of thread) at the time shown, with the same shape: types, fake, conformance suite, registry entry and a D#.

## Lane schedule from today (3 builders)
1. Now: 03d and 03e (building); 03b starts now on `tests-ahead/bp-03b` (adds `tests/unit/contracts/research.real.test.ts` to its tests-first commit) and merges right after 03d.
2. When CT-1 is merged and a builder slot frees: 03c, then 04a (built on CT-1 fakes; merges after 03c).
3. Next free slots, in order: 04b, 05a (once 03b and 03e are merged), 09b (once 03d and 03e are merged; must merge before 12a).
4. From then on, follow the table: whenever a slot frees, start the earliest startable P6a prompt; only if none is startable, start the earliest startable P6b/P6c/P6d prompt (D185).
Tests-ahead lanes stay one prompt ahead of each builder; pre-flight batches are unchanged.

## Evidence: how the real dependencies were checked (PR 6)
For every prompt from BP-03d to BP-33 (`prompts/BP-*.md`) I read:
1. its "Depends on" line, its `<context>` (which DATA_MODEL tables it reads) and its `<scope>` In / Out lists (which earlier prompt's code it calls, which tables and screens it adds);
2. the bug register (`docs/spec/BUG_PREVENTION.md`): when prompt Y re-tests a row homed in prompt X ("Also" column), Y needs X's test file, so Y should not start before X merges (`python3 scripts/bugs_for.py BP-NN`);
3. the shared files every prompt edits (below), which decide how painful a merge is.

Every "Depends on" line in `docs/BUILD_PLAN.md` names the prompt just before it, so the declared graph is a single chain. The table below gives the **real** dependency: the earliest prompts whose code, tables or bug tests this prompt actually uses.

### Real dependencies (remaining prompts, PR 6)
| BP | Declared | Really needs (merged first) | Why |
|---|---|---|---|
| BP-03d | 03a | 03a | wraps the 03a model client with cost reservation; `cost_ledger` |
| BP-03b | 03d | 03d | every web search/fetch must be reserved and capped first (GC-G3, plan "Moved", D105) |
| BP-03c | 03b | 03b | QX uses the 03b quote checker and fetcher; re-tests AI-40, AI-73 |
| **BP-03e** | 03c | **01b, 03a only** | Gmail adapter, outbox, reply checks: no AI, no web research, no QX ("auto-replies recognised by headers (no AI)") |
| BP-04a | 03e | 03c | site read goes through web fetch (03b) and QX (03c); the inbox step comes later (BP-11) |
| BP-04b | 04a | 04a, (03e) | wizard registry; the Blockers panel shows "Connect Gmail", which reads 03e's connection state |
| BP-05a | 04b | 04b, 03b, 03c, 03d | rubrics/stage configs, sources, QX, cost cap |
| BP-05b | 05a | 05a | accounts, `account_fit`; replaces 03d's test-only start route |
| BP-06 | 05b | 05b, 03e | re-tests UI-62, UI-93 (homed 05b); email check uses the 03e DNS-over-HTTPS helper |
| BP-07 | 06 | 06, 03e | Why rows, evidence gate; voice samples from the Sent folder (03e) |
| BP-08 | 07 | 07 | drafts in the deck |
| BP-09 | 08 | 08, 03e | re-tests UI-04, UI-52 (08); email-to-self notifications use the 03e adapter |
| **BP-09b** | 09 | **03d, 03e** | hosting, headers, status flag, "Report a problem", privacy page, runbook: no product feature. Re-tests JOB-43 (homed 03d); the status flag is polled during 03e's send sessions. First consumer of the flag is BP-12a |
| BP-10 | 09b | 09 | first value runs research → draft → review → approve; nothing from hosting |
| BP-11 | 10 | 09, 09b (privacy page), 03e, 05a, 07 | manual path copies approved items (09); consent + DNS helper (03e); `suppress()` writes the 05a suppression table; footer (07). Nothing from BP-10 |
| BP-12a | 11 | 11, 09b, 09, 03e | canSend checks the operator flag (09b), approval hash (09), legal identity/region (11), outbox (03e) |
| BP-12b | 12a | 12a | scheduler and message builder on the gate |
| BP-13 | 12b | 12b, 11 | cancels scheduled steps; re-tests EM-59, JOB-40 (12b), EM-51/43/71 (11) |
| BP-13b | 13 | 13 | drills need suppression-survives-restore |
| BP-14 | 13b | 13 | "suppression cancels to_paste steps" needs 13's cancellation; nothing from 13b |
| BP-15 | 14 | 14, 13, 12b | "They replied" from 14 goes through triage; re-tests EM-45 (13), EM-65/UI-33 (12b) |
| BP-16 | 15 | 12b, 04a, 03e | meetings + booking capture in the 03e check; written so 15 works before it ("add your booking link") |
| BP-17 | 16 | 16 | meetings; re-tests JOB-24 |
| BP-18 | 17 | 17 | deals; re-tests JOB-20 (16) |
| BP-19 | 18 | 18 | north star and learning read deal moves and meetings |
| BP-20 | 19 | 19 | canary + rollback "per LEARNING" are built in 19 |
| BP-23 | 20 | 19 | re-tests SEC-35 (19); export/erase must cover every table |
| BP-24 | 23 | 23 | sample data across every P6a screen; changes no approval or sending |
| BP-25 | 24 | 23 | research area only; no rows shared with 24 |
| BP-26 | 25 | 23 | mail adapter (Outlook), reply flows; no rows shared with 24/25 |
| BP-27 | 26 | 23 | kits and pipeline only |
| BP-28 | 27 | 23 (19, 20) | learning extras; proposals need 20's regression suite |
| BP-29 | 28 | 24, 25 | saved views and bulk triage sit on the same lists 24 and 25 change; toggles on 23 |
| BP-30 | 29 | 27, 25 | call-recording consent script comes from 27; enrichment results as sourced evidence (25) |
| BP-31 | 30 | 23, 09b | company sign-in, data location, Google verification materials; nothing from 24–30 |
| BP-32 | 31 | all of the above | role-aware actions across every feature |
| BP-33 | 32 | 32 | re-tests DB-23, DB-65, SEC-42 (32) |

## What every pair of branches in flight must handle
1. **Migration numbers.** Migrations are one numbered list in `src/lib/db/migrations.ts`. Two branches will both pick the next number. The branch that merges second renumbers its migration (safe while unmerged; nothing is deployed). Tests-first commits must not hard-code a migration version number or name, or the renumber would mean editing a locked test.
2. **No rebase, no force-push.** The branch that merges second runs `git merge origin/main` (not rebase), then `pnpm verify:full` again on the merged tree and waits for all 4 CI checks. The `.verify` fingerprint is tied to the tree, so a run from before the merge does not count.
3. **Shared bookkeeping files:** `docs/BUILD_LOG.md`, `docs/STATUS.md`, `docs/build_queue.json`, `docs/BUILD_LESSONS.md`, the control inventory, the CSP allowlist. Merge conflicts here are simple appends; resolve them, never drop a row.
4. **Owner-sealed `tooling/mutation-scope.json` / `stryker.conf.json`.** Two branches widening it at the same time need two approvals and will conflict; only one parallel branch per wave should touch it.
5. **Bug-test files.** Where two parallel prompts both list the same row ("Also"), only the home prompt writes `tests/bugs/<ID>.test.ts`; the other waits for it. `tests/unit/contracts/dag.test.ts` checks this for the whole DAG: every bug row a prompt re-tests from an earlier home has that home among its merge gates.
6. **One owner per branch** (project lanes): a second builder works only on its own `bp-NN` branch and claims the prompt on its GitHub issue.

## Found while checking (for the pre-flight lane)
- Fixed in PR 12: `tooling/mutation-scope.json` now activates `src/lib/compliance/qx*.ts` with BP-03c (it named BP-03b).
- Settled by D162 (BP-03e pre-flight): `sends` and `replies` keep person/account/step links nullable until BP-05a and BP-07 add them.
- Found by the D184 DAG check: BP-23 re-tests DB-101, homed in BP-13b, which the old chain reached only through order; BP-13b is now one of BP-23's merge gates.
