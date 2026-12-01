# Build log
> Purpose: record of every build prompt run, pass/fail per test, evidence, open issues · Load: warm · Updated: 2026-12-01 · Format: | BP | date | tests-first commit (tag) | tests | evidence | open issues |

| BP | Date | Tests-first commit | Tests | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-00 | 2026-11-30 | — (pre-rails) | 3/3 pass | git ls-files: 0 private/ files; validator PASS (1598/2000 hot words); repo public at github.com/aliciagu333/gtm-dashboard; secret scan: 0 hits | none |
| BP-00a | 2026-12-01 | bp-00a-tests-first | FAILING (1 blocked): 125/126 vitest; `pnpm verify:full` → checks:ok(17), lint:ok, typecheck:ok, unit:ok(9), contracts:ok(24), bugs:ok(74), acceptance:FAIL(1); db/e2e/control-inventory/mutation/perf/founder-day n/a (not yet activated) | Rails scaffolded and proven: 48 vitest files, every planted fixture caught by its rail, `pnpm build` static export OK, CI workflow lint-clean. Sole failure: off-by-one in a locked acceptance test (D124). Also pre-existing validator failure (D125) | D124 (locked-test off-by-one — needs Alicia), D125 (pre-existing validate_context), .env.example blocked by env Read-deny, step 10 GitHub rules pending Alicia |
| BP-00a | 2026-12-01 | FAILING (stop hook) | validate_context.py: messages 94 · requirements R1-R37 · decisions 125 · asks 248 · hot words 1972/2000 · bugs 387 mapped · coverage F 154/154 GC 49/49 · prompts written 42/42 FAIL: messages with no asks in ASK_LEDGER: [89, 90, 91, 92, 93] | open |
