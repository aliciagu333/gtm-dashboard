# BP-12b build log
> Purpose: build record for BP-12b · Load: cold · Folded into BUILD_LOG.md after merge (D177)

| BP | Date | Tests-first commit (tag) | Pass/fail per test | Evidence | Open issues |
|---|---|---|---|---|---|
| BP-12b | 12-07 | d50529a on bp-12b (tests from tests-ahead 913ec2a; no tag, D304) | pure Tier 1 tests pass; database, scheduler, pause and message tests are needsProvider (BP-07/09/12a) and run once those are in | verify:fast green (checks 17, lint, typecheck, unit 459); acceptance+bugs+contracts 1120 green with exclusions; test:db 30/30; chromium shell+journey e2e 9/9; perf budgets 5/5 | wire src/lib/send/upstream.ts to BP-11/12a/09 real modules once they are in integration (D462, D463) | 12-08 07:30 UTC: merged integration 3f68a43; send path wired to BP-07/09/11 (D463, D464); bp-12a + bp-12b acceptance and send-gate.real 125/125, tests/db 70/70; remaining verify:fast dup-exports are integration's own.
