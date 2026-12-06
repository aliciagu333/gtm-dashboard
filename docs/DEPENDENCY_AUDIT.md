# Dependency audit: which build prompts could run in parallel
> Purpose: real dependencies between the remaining build prompts, and which ones could safely be built at the same time · Load: warm (when planning lanes) · Updated: 2026-12-06 · Format: STANDARDS.md §1

## In plain words (for Alicia)
- The approved plan runs the prompts one after another. Most of them really do need the one before, so that stays.
- A few prompts don't use anything from the prompts just before them. Those could be built by a second builder at the same time, without changing what gets built or lowering any check.
- The two best ones: **Gmail core (BP-03e)** and **website hosting (BP-09b)**. Both have steps only you can do (a test Gmail address; a free Cloudflare account). Built on the side, those steps no longer hold up everything else.
- Later, most of the "extras" prompts (BP-24 to BP-31) are about separate parts of the app and could be built two or three at a time.
- Together this could take roughly a quarter of the prompts off the waiting line. Nothing here is switched on yet: running two builders at once changes the "one build prompt at a time" rule, so it needs your OK first.

## How this was checked
For every prompt from BP-03d to BP-33 (`prompts/BP-*.md`) I read:
1. its "Depends on" line, its `<context>` (which DATA_MODEL tables it reads) and its `<scope>` In / Out lists (which earlier prompt's code it calls, which tables and screens it adds);
2. the bug register (`docs/spec/BUG_PREVENTION.md`): when prompt Y re-tests a row homed in prompt X ("Also" column), Y needs X's test file, so Y should not start before X merges (`python3 scripts/bugs_for.py BP-NN`);
3. the shared files every prompt edits (below), which decide how painful a merge is.

Every "Depends on" line in `docs/BUILD_PLAN.md` names the prompt just before it, so the declared graph is a single chain. The table below gives the **real** dependency: the earliest prompts whose code, tables or bug tests this prompt actually uses.

## Real dependencies (remaining prompts)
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

## Could run in parallel
"Window" = when a second builder could start it and the latest it must merge. Risk = how much shared code the two branches touch.

| # | Parallel lane | Alongside | Window | Risk | Why it is safe |
|---|---|---|---|---|---|
| 1 | **BP-03e** Gmail core | 03d → 03b → 03c → 04a | start now; merge before BP-04b's tests-first commit (06, 07, 09 use it) | Low | Uses only 01b and 03a. No bug row links it to 03d/03b/03c/04a. Its human step (second Gmail address, Reply watcher) no longer blocks the main line |
| 2 | **BP-09b** static-site ops | the main line from 04a to 11 | after 03d and 03e merge; merge before BP-12a | Low–medium (touches `.github/workflows/ci.yml`, CSP files) | No product feature reads it until 12a's canSend. Its human steps (free Cloudflare account, token, production OAuth client) wait without blocking anything |
| 3 | BP-10 first value + BP-11 inbox/legal | each other | after 09 (and 09b if lane 2 is used) | Medium (both add to Today and the setup wizard) | Neither uses the other's code; no bug rows link them. BP-10's founder-day smoke must keep passing after 11 adds setup steps, the same as in the serial order |
| 4 | BP-13b drills + BP-14 LinkedIn | each other | after 13 | Low | 13b adds tests and runbook entries only; 14 adds `linkedin_actions` and its own screens; no rows link them |
| 5 | BP-20 judges/evals + BP-23 notifications/data rights | each other | after 19 | Low–medium | No rows link them. 23's export must also include 20's `judge_reports` table (check whichever merges second) |
| 6 | P6b extras: BP-24, 25, 26, 27, 28, 31 | each other (2–3 at a time) | after 23 | Medium | No bug row is homed in one and re-tested in another; each owns a separate area (onboarding/review, research, sending/replies, kits/pipeline, learning, sign-in/verification). BP-26 (Microsoft app registration) and BP-31 (Google verification) have long outside waits, so starting them early helps most |
| 7 | BP-29, then BP-30 | rest of P6b | 29 after 24 + 25; 30 after 25 + 27 | Medium | see the table above |

## Keep in strict order
- **03d → 03b → 03c → 04a → 04b → 05a → 05b → 06 → 07 → 08 → 09**: each uses the previous one's tables, agents or bug tests (see table).
- **11 → 12a → 12b → 13**: the sending path; every step re-tests the one before.
- **14 → 15 → 16 → 17 → 18 → 19**: replies, meetings, deals and learning feed each other. BP-15 ∥ BP-16 is possible on paper (16 was written to come after 15 but nothing in 15 needs it), but both change the same Gmail reply-check loop, so the merge risk is high; not recommended.
- **32 → 33**, last: shared workspaces touch every feature.

## What every parallel pair must handle
1. **Migration numbers.** Migrations are one numbered list in `src/lib/db/migrations.ts`. Two branches will both pick the next number. The branch that merges second renumbers its migration (safe while unmerged; nothing is deployed). Tests-first commits must not hard-code a migration version number or name, or the renumber would mean editing a locked test.
2. **No rebase, no force-push.** The branch that merges second runs `git merge origin/main` (not rebase), then `pnpm verify:full` again on the merged tree and waits for all 4 CI checks. The `.verify` fingerprint is tied to the tree, so a run from before the merge does not count.
3. **Shared bookkeeping files:** `docs/BUILD_LOG.md`, `docs/STATUS.md`, `docs/build_queue.json`, `docs/BUILD_LESSONS.md`, the control inventory, the CSP allowlist. Merge conflicts here are simple appends; resolve them, never drop a row.
4. **Owner-sealed `tooling/mutation-scope.json` / `stryker.conf.json`.** Two branches widening it at the same time need two approvals and will conflict; only one parallel branch per wave should touch it.
5. **Bug-test files.** Where two parallel prompts both list the same row ("Also"), only the home prompt writes `tests/bugs/<ID>.test.ts`; the other waits for it. None of the pairs recommended above share a row.
6. **One owner per branch** (project lanes): a second builder works only on its own `bp-NN` branch and claims the prompt on its GitHub issue.

## Found while checking (for the pre-flight lane)
- `tooling/mutation-scope.json` activates `src/lib/compliance/qx*.ts` with **BP-03b**, but QX is built in **BP-03c** (`prompts/BP-03c-quarantine-signals.md` scope). Once BP-03b is logged passing, that glob matches no file and `verify:full` fails. It should probably name BP-03c.
- BP-03e creates `sends` and `replies`, which in DATA_MODEL §3c/§3d point to `sequence_steps` (BP-07) and `people` (BP-05a). This is the same in the serial order; the BP-03e pre-flight should confirm how the stop-steps trigger works before those tables exist.

## Turning it on
Not active. Running a second builder changes the project's "one build prompt at a time" lane rule, so it needs Alicia's approval and a D# in docs/DECISIONS.md. Suggested first step if approved: lane 1 (BP-03e) now, lane 2 (BP-09b) after 03d and 03e merge.
