# BP-09b build log
> Purpose: build record for BP-09b · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit (tag) | Pass/fail per test | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-09b | 12-07 | f501fdb (final tests-first state; first commit 968625c, then @spec tags) (tests-ahead draft; cloud can't push tags, D304 precedent: builder tags it `bp-09b-tests-first` or names this hash) | tests-first only: 13 files, all failing for the right reason (missing tooling/ops/*, src/lib/ops/*, deploy.yml, docs/ops/RUNBOOK.md, privacy/terms pages, `servedVersionBanner`; DB-75 send-guard reserved-domain rule) | `pnpm exec vitest run tests/acceptance/bp-09b-*.test.ts` + 8 bug files: 13 failed files, only DB-75's 2 existing-guard checks pass | e2e spec needs BP-03e's `dbQuery` (merge main after BP-03e merges); not built yet |
