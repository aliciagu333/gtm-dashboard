# BP-01a: Data model foundation, row security, audit log, database lints
Serves: R1, R9, R12, R23, R25 | Decisions: D81, D84, D100, D101, D105, D107, D108 | Phase: P6 | Depends on: BP-00a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M65, D110) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Row-level security (RLS: the database itself decides which rows each user may see) is on for every tenant table from the first migration. No tenant table ships without a policy and an isolation test.
- No role has DELETE on tenant tables, and nobody can UPDATE or DELETE audit_log. Never add a column that holds a score, confidence or probability.
- The repo is public: secrets only in `.env.local` (gitignored) and Supabase Vault; never in code, logs or chat.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/DATA_MODEL.md §1 Conventions, §2 Enums, §3a Tenancy, §3e (audit_log row only), §6 RLS (rows for workspaces, legal_identity, memberships, audit_log), §7 Audit log
- docs/spec/GUARDRAILS_CODE.md GC-G4, GC-I1
- docs/design/PERMISSIONS.md "Roles" and "Test rule"
- docs/spec/BUG_PREVENTION.md §2 rails; docs/DECISIONS.md D105, D107, D108
Feature IDs covered: none (foundation for all). Guardrail IDs enforced: GC-G4, GC-I1.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-01a`. Every printed row becomes a test (pgTAP for database rows, run as `authenticated` and `anon`, never as `postgres`, DB-27), committed and tagged before the code. Key rows that shape the design:
- DB-01, DB-17, DB-73: an event trigger turns RLS on for every new table; default privileges for anon/authenticated are revoked; a standing meta-test fails any table without RLS, from this first migration on.
- DB-03: no view without `security_invoker`; the Supabase database linter runs in CI.
- DB-04, DB-15, SEC-04: every SECURITY DEFINER function sets `search_path = ''`, checks the caller inside, sits outside the exposed schema where possible, and EXECUTE is granted only to the roles that need it.
- DB-40, SEC-36, DB-41: audit rows are written only by `audit_append()`, with a per-workspace transaction lock and a gapless per-workspace sequence; verification orders by that sequence (200 concurrent appends test).
- DB-24, DB-25, DB-99: UPDATE policies have WITH CHECK on workspace_id; no DELETE grants; no ON DELETE CASCADE from tenant tables.
- DB-60, DB-64: every time column is timestamptz; expiries computed with the injected clock.
- DB-102: every migration that adds a required field ships a backfill; tests run new migrations on the previous prompt's fixture database.
</bug_guards>

<objective>
Every later table inherits a proven pattern: workspace isolation, owner-only seats, no deletes and a tamper-evident audit log, each checked automatically in CI.
</objective>

<scope>
In:
- Migrations: every enum in DATA_MODEL §2; the §3a tables (including the D108 fields: invite token hash, expiry, resend counters, weekly_goal, agent_card_seen_at, last_used_at) except signoff_links and signoff_decisions (BP-22); audit_log + `audit_append()` + nightly verify; `ws_role(ws)`; email lower-casing + `email_hash` with the pepper in Vault.
- RLS policies for these tables per DATA_MODEL §6; the agent role with a short-lived JWT carrying `workspace_id` (DATA_MODEL §1).
- Isolation test generator reused by every later prompt; SQL policy-mutation script activated (rail BR-4).
- Database lints in CI: (a) RLS + policy on every table with `workspace_id`; (b) no column matching `score|confidence|probability`; (c) no DELETE grant on tenant tables; (d) no UPDATE/DELETE grant on audit_log; (e) Supabase linter clean.
- A test-only seed that creates Owner, Admin, Member and Viewer users in two workspaces (later prompts reuse it).
Out (do NOT do): sign-in pages, sessions or the action wrapper (BP-01b); app shell (BP-02); agents or jobs (BP-03a); research, sending or reply tables (their own prompts); signoff tables (BP-22); any hosted project (BP-09b).
Be ambitious inside the scope: handle concurrency, NULLs, clock edges and bad input, not just the happy path.
</scope>

<steps>
1. Tests first: write every acceptance test (each with an `@spec:` tag) and every `bugs_for.py BP-01a` row as failing tests; commit and tag `bp-01a-tests-first`. → Gate: all new tests fail for the right reason.
2. Migration: enums and §3a tables with the listed constraints (one active Owner per workspace; Admin cannot change an Owner row; owner_delegations cannot include send approval; li_daily_cap 0–30; agency_managed = agency_id not null). → Gate: `supabase db reset` succeeds; each constraint rejects a bad row.
3. Event trigger for RLS, revoked default privileges, `ws_role(ws)`, policies per §6, agent JWT role. → Gate: isolation generator shows 0 leaks for every role.
4. `audit_append()`, hash chain, triggers for role, seat and delegation changes and Owner hand-off; nightly verify. → Gate: tamper and 200-concurrent-append tests pass.
5. Vault pepper and secrets; redacting log helper. → Gate: no role can select secrets.
6. Policy-mutation script and database lints (a)–(e), each with a failing fixture. → Gate: every mutation turns a test red; every lint fails on its fixture.
7. Test seed with four roles in two workspaces. → Gate: later-prompt fixtures load it.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no UI in this prompt.
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given user A in workspace X When A queries every table with workspace_id for workspace Y, as any role or as the agent role Then 0 rows return (GC-G4).
- Given any role, including service code When it runs UPDATE or DELETE on audit_log Then it is denied (GC-I1).
- Given a row in audit_log altered directly by a superuser When the nightly verify runs Then it reports the broken row (GC-I1).
- Given 200 concurrent audit appends across 3 workspaces When verify runs Then each chain is valid and its sequence has no gaps (DB-40).
- Given a workspace with an active Owner When a second active Owner is inserted Then it fails; When an Admin updates the Owner row Then it fails.
- Given an owner_delegations insert that includes send approval Then it fails.
- Given any role When it selects Vault secrets Then it is denied, and test logs contain no token or raw email (GC-G4).
- Given a migration that adds a column named fit_score, a tenant table without RLS, a DELETE grant or a view without security_invoker When CI runs Then CI fails.
- Given a role change When it is saved Then one audit_log row records actor, time, old and new role.
- Given each RLS policy rewritten to `true` by the mutation script Then at least one test fails for each.
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-01a-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-01a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 10/10 — pasted output.
- Bug-register rows for BP-01a (home + also) with a passing test: 100% — `bugs_for.py BP-01a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
- Tenant tables with RLS and an isolation test: 100%; cross-workspace rows leaked: 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-01a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
