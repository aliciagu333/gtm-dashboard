# BP-12b build log
> Purpose: build record for BP-12b · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit (tag) | Pass/fail per test | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-12b | 12-07 | 913ec2a on `tests-ahead/bp-12b` (tests-ahead draft; cloud can't push tags, D304 precedent: the builder tags it `bp-12b-tests-first` or names this hash) | DRAFT, not built. 4 acceptance files, 42 bug files, 1 e2e spec (7 contract rows); every vitest file fails for the expected reason: the BP-12b modules do not exist, and earlier prompts' code (BP-12a gate and dispatch, BP-03e mail code and `tests/support/mail.ts`, BP-09 approval, BP-11 manual path and footer) is not on main yet | `pnpm exec vitest run tests/acceptance/bp-12b-* <BP-12b bug files>`: 46 failed files, each at import (missing module); `python3 scripts/bugs_for.py BP-12b --check`: all 42 bug tests exist; `node tooling/checks/spec-tags.mjs tests/acceptance`: ok; eslint clean | Builder notes below |

## Notes for the builder (tests-ahead lane, D461)
- Base: rebase this branch on main after BP-12a merges. `tests/support/outreach.ts`, `seams.ts` and `gate.ts` are the same files as on `tests-ahead/bp-12a`; keep one copy. `tests/contracts/registry.json` gains 7 rows next to BP-11's and BP-12a's.
- Coverage: 15/15 acceptance tests (tests/acceptance/bp-12b-{window,scheduler,message,pause}.test.ts), 7/7 contract rows (tests/e2e/bp-12b-sending.spec.ts), 42/42 bug rows (28 home as `<ID>.test.ts`, 14 re-tests as `<ID>.bp12b.test.ts`).
- Helpers: `tests/support/sched.ts` has an Intl-only oracle (`local`, `at`, `inDefaultWindow`), the 20 DST zones and `zoneWorld(personZone, hqZone)` on top of BP-12a's `gateWorld`.
- Module API the tests fix (full signatures in each test file's header comment): see D461. `buildFinalMessage` also takes `quoted` (text placed after the footer) and `fromName` (RFC 2047 display name, EM-09). `runSchedulerTick` takes BP-12a's sendStep deps plus an optional `drive` (the pause file is read before every send).
- Zone order follows the prompt (person, HQ, wait and ask). JOB-31's proof in the register says "Owner tz with the assumption shown"; the test follows the prompt and D461 records why.
- E2E config flags the app must honour (never in production) are listed at the top of tests/e2e/bp-12b-sending.spec.ts (sending, scheduled, paused, confirmation, drive, operatorStatus, outreach with time zones). KILL.operator is the banner element (`data-contract="KILL.operator"`).
- Status strip: "Sending paused" is the Blockers heading; the tests only forbid the state word "Sending" on its own while paused.
