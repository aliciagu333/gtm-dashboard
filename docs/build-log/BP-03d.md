# BP-03d build log
> Purpose: build record for BP-03d · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit | Tests | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-03d | 2026-12-06 | bp-03d-tests-first-r2 (@ 438555d; local tag because the cloud blocks tag pushes; the remote `bp-03d-tests-first` at a0afbcc is a stray from a stopped session, left in place and superseded, D304; post-tag test corrections in D302, authorized by D140) | **PASS** — every active rung GREEN on the final tree: unit, acceptance, contracts, bugs (AI-15/16/17/21/22/23/24/25/27/28/29, JOB-43), control inventory 0 untested (SETTINGS.cost.cap/table, BULK.estimate.confirm/cancel), db (cost-ledger upgrade v5→v6), e2e on chromium, firefox and webkit | `pnpm verify:full` → .verify/result.json; `CI=1 pnpm exec playwright test` (3 engines); mutation on the cost files 90.44% (guarded 85.29, prices 88.89, reservation 92.40; break 80); reviewer agent (fresh context) PASS. Decisions D300–D304 | Non-blocking reviewer notes: pause_turn re-reserves with the original input size; tag-manifest check not in CI. |
