# Status
> Purpose: where the project is right now · Load: hot · Updated: 2026-12-07 · Format: STANDARDS.md §1

Phase: P6 build, browser-first $0 website (R37, D118). Product, not hackathon (R33)
Now: merged with all rungs green and reviewer PASS: BP-03d (PR 29), BP-03e Gmail core (PR 30), BP-09b hosting pipeline (PR 66). Building per the DAG (D184): BP-03b (PR 65), BP-03c, BP-04a (PR 70), BP-04b (PR 62), BP-05a. Tests-first branches exist for every later prompt (tests-ahead/bp-NN).
Next: docs/build_queue.json `starts_after`/`merges_after`; BP-03b merges next, then BP-03c, BP-04a, BP-04b; BP-05a merges after 04b+03c.
Blockers: none.
Human tasks (Alicia): Cloudflare hosting key (#19; live staging deploy waits on it); Gmail test address and live Reply watcher check (#15; build uses fakes).
Redirects this phase: 0
Open asks: see ASK_LEDGER.md (status pending/in-progress)
