# BP-05a build log
> Purpose: build record for BP-05a · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit | Tests | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-05a | 2026-12-07 | a9a69b4 on `tests-ahead/bp-05a` (tests-ahead lane; untagged because the cloud refuses tag pushes, D304 precedent). Test changes after it: D360, D363-D365, D367, D368 (no assertion weakened). Two-tier testing (D197) arrived mid-build: every test already written is kept; nothing Tier 2 was left unfinished | **PASS.** `node tooling/verify.mjs full --except mutation --out …` on the final tree (merge of main 6b1729a and bp-04b 7f8b3e6): checks 17, lint, typecheck, unit 375, acceptance 403, contracts 28, database 26, e2e 127 on chromium/firefox/webkit, control inventory 9, bugs 481, performance 2, all green. Mutation runs as CI shards (D186). `bugs_for.py BP-05a --check`: Tier 1 rows covered. Founder-journey e2e has step 0 (3 engines) | Commands above; `CI=1 pnpm exec playwright test` on 3 engines; reviewer agent (fresh context). Decisions D360-D369 | Merges after BP-04b (PR 62, carries BP-04a) and BP-03c (PR 80); migrations then renumber to main's order (D369). BP-05b (PR 82) merges after this. |

## What was built
- Schema v12 `research_engine`: segments, step0_inputs, accounts (state machine), people, criterion_checks (database-set expiry), account_fit view (integers only), suppression, and the database gate that refuses a research job before step 0.
- Step 0 per stage inside the setup wizard (order 40): pre-seed hypothesis with keep/kill rule; seed best and lost customers; Series A+ closed-won deals; streamed CSV import with preview, confirm and cancel; shared facts from agent 16 that the founder edits, removes ("Not true") or confirms, which bumps the config version.
- Researcher (plan, search, QX, claims, counter-searches, judge, criteria, tier), verifier (stale, dead link, mismatch), batch request/run, stage-switch rescoring, tiers A-D, dedupe questions (Same company? / Same person?), recontact rule, criterion override with a note.

## Review
- Fresh-context reviewer, 2026-12-07: **PASS**. It found no blocking gaps. It re-ran the BP-05a acceptance and all bug tests (236 files, 551 tests), tsc, eslint and `bugs_for.py --check` (6 of 6 Tier 1).
- Non-blocking notes:
  - (1) The local .verify/result.json is from an earlier partial run; CI's shard merge writes the full result.
  - (2) Some agent-bookkeeping `writeInfra` calls (tier, stop reason) use random idempotency keys. Those writes are plain updates and are safe to repeat.
  - (3) Trigger age uses SQL `now()`, like the rest of the database layer.
