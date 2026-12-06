# Status
> Purpose: where the project is right now · Load: hot · Updated: 2026-12-06 · Format: STANDARDS.md §1

Phase: P6 build, browser-first $0 website (R37, D118). Product, not hackathon (R33)
Now: BP-03a (AI platform 1) built on `bp-03a` — founder's own Anthropic key store (non-exportable WebCrypto, separate from PGlite), the one model client (browser-direct CORS, pinned registry + retired-model guard, plain outcomes for every non-success stop, one retry layer, pacer ≤2, pause_turn, prompt caching, send-tool ban), local run log `agent_runs` (hashed persons, NOT NULL request_id), local job queue `jobs`/`job_heartbeats` (deterministic idempotency, step-level exactly-once, stuck-reap, overdue re-eval, tz-change recompute), agent questions (safe default never a send), and Settings → AI UI. Full ladder GREEN: checks 17, unit 58, acceptance 90, e2e 35, control-inventory 3, bugs 271, mutation 120, performance 2 (0 failures, 0 untested controls). Migrations v3/v4/v5 added (all timestamptz, no secret-named columns). All writes route through the action wrapper / writeInfra (BR-3 scan green). Decisions D151–D156 recorded. Reviewer (fresh context): VERDICT PASS — no weakened test or safety guard. Committing → push bp-03a → PR → 3-engine CI → merge.
Next: BP-03b (per BUILD_PLAN order).
Blockers: none.
Human tasks (Alicia): widen tooling/mutation-scope.json to cover BP-03a safety code (D152, owner-sealed file); add Console org + key on localhost when first using AI (BP-03a step 2, not a build blocker — build runs against fakes). Sign-in step-2 confirmed.
Redirects this phase: 0
Open asks: see ASK_LEDGER.md (status pending/in-progress)
