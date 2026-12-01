# BP-01a: Browser database: Postgres in a worker, multi-tab leader, migrations and upgrade fixtures, core tables, audit log, storage health
Serves: R12, R16, R25, R37 | Decisions: D100, D107, D108, D118 | Phase: P6 | Depends on: BP-00a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- A founder's data must never be lost or half-written: every write is one transaction through the leader tab; a crash leaves either the whole change or none of it.
- Migrations are forward-only, run once, inside a transaction, and never leave a half-migrated database; a newer database than the code opens read-only.
- The audit log is append-only (GC-I1) and no table ever stores a Google token, password or AI key (GC-G4).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- ARCHITECTURE_V2_INTEGRITY §2 (where data lives), §8 (updates without losing data), §10–§11
- docs/spec/DATA_MODEL.md §0 (browser-first), §1 enums, §3a (workspaces, memberships), §7 (audit log hash chain)
- docs/spec/GUARDRAILS_CODE.md §0, GC-G4, GC-I1; docs/spec/BUG_PREVENTION.md §2b
- PGlite docs: multi-tab worker, IndexedDB storage (`idb://`), durability options
Feature IDs covered: none (foundation for every feature). Guardrail IDs enforced: GC-G4, GC-I1.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-01a`. Every printed row becomes a test, committed and tagged before the code. Key rows: DB-103 (Safari 7-day purge: the database exposes a "local is empty or older than the latest backup" check that BP-01b uses), DB-104 (persistent storage), DB-105 (quota), DB-106 (private window), DB-107 (two tabs), DB-108 (leader closes mid-write), DB-109 (migrations), DB-40 and SEC-36 (audit hash chain under concurrency), DB-25 (no-delete rules enforced by triggers, not only app code), DB-60 and DB-64 (timestamptz and statement time), DB-71, DB-72, DB-99, DB-102.
</bug_guards>

<objective>
Every founder gets a real Postgres database inside their own browser that keeps every change, survives reloads and multiple tabs, upgrades safely, and tells them plainly if the browser might not keep their data.
</objective>

<scope>
In:
- PGlite in a Web Worker with IndexedDB storage (`idb://gtm`), strict durability (no relaxed mode); PGlite's multi-tab worker with leader election; a typed query client used by all app code (no direct PGlite access outside it).
- Migration runner: numbered SQL files with checksums, a `schema_version` table, run once by the leader inside one transaction (except `ALTER TYPE … ADD VALUE`, which runs alone, DB-71); a hook `beforeMigrate()` that BP-01b wires to "back up first" (until then it exports a local snapshot); refuses and goes read-only when the database is newer than the code.
- Upgrade fixtures: a script that saves a database snapshot per released schema version into `tests/fixtures/schemas/`; CI upgrades every saved snapshot to the newest schema and compares with expected data.
- Core tables (DATA_MODEL §0, §3a, §7): workspaces (one row in v1), memberships (the founder as Owner), audit_log (hash chain; triggers reject UPDATE and DELETE), app_meta (change_counter raised by one in every write transaction, used by backups), settings_local, diagnostics (redacted error log).
- A schema check in CI: no column named or typed to hold tokens, passwords or keys (GC-G4).
- Storage health: request `navigator.storage.persist()` at the right moments (after sign-in in BP-01b, after install in BP-02; expose the function now); daily `estimate()` with a warning at 70%; private-window detection that switches to demo-only mode; an integrity check (hash chain verify, row counts, foreign keys) run after migrations and on demand.
- A developer-only diagnostics page (hidden in production) showing leader tab, schema version, storage status and integrity result.
Out (do NOT do): Google sign-in and Drive backup (BP-01b); product tables beyond the core (their own prompts, each with a migration and an upgrade fixture); product UI (BP-02).
Be ambitious inside the scope: a tab killed mid-write, two tabs racing, a quota error on commit, an old database opened by new code and the reverse.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-01a` row as failing tests; commit and tag `bp-01a-tests-first`. → Gate: all fail for the right reason.
2. Spike (BR-11): on Chromium and WebKit, write 1,000 rows across two tabs, kill the leader mid-write, reopen; record durability and leader handover in BUILD_LOG. If WebKit fails, fall back to one writing tab with a "This workspace is open in another tab — use it there" message and record a D# (type: resolution). → Gate: spike result logged.
3. Worker, leader election and typed query client. → Gate: DB-107 and DB-108 tests pass.
4. Migration runner, `beforeMigrate()` hook, read-only on newer schema, upgrade-fixture script. → Gate: DB-109 tests pass.
5. Core tables, audit hash chain with no-update/no-delete triggers, change counter. → Gate: GC-I1 and DB-40 tests pass.
6. Storage health: persist(), estimate(), private-window mode, integrity check. → Gate: DB-104, DB-105, DB-106 tests pass.
7. Schema check for secret-like columns; developer diagnostics page. → Gate: GC-G4 check fails on a planted `token` column.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI. The developer diagnostics page is excluded from production builds (checked in CI).
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given two tabs editing the same record alternately 50 times Then every edit is kept in order and the integrity check passes (DB-107).
- Given the leader tab closed in the middle of a write transaction Then the action is applied exactly once or not at all, and the other tab becomes leader within 2 seconds (DB-108).
- Given a committed write and a page reload Then the data is there; Given a crash before commit Then no partial rows exist (DB-105).
- Given a simulated QuotaExceededError on commit Then nothing partial is saved and the founder sees a plain message with how to free space (DB-105).
- Given `navigator.storage.persist()` returns false Then the storage status says "Your browser may clear data — keep backups on" (DB-104).
- Given a private-window fixture Then real work is disabled with "Private window: your work won't be kept" and demo mode still works (DB-106).
- Given every saved schema snapshot When upgraded to the newest schema Then data equals the expected snapshot; Given a migration that fails half-way Then it rolls back, the previous schema keeps working and data is intact (DB-109).
- Given a database whose schema is newer than the running code Then the app opens read-only and asks to reload (DB-109, UI-94).
- Given an UPDATE or DELETE on audit_log Then it is rejected; Given 200 concurrent audit inserts Then the hash chain verifies with no fork (GC-I1, DB-40, SEC-36).
- Given the full schema When the CI schema check runs Then no column stores a Google token, password or AI key; a planted `access_token` column fails the check (GC-G4).
- Given any write transaction Then app_meta.change_counter rises by exactly one (DB-110 groundwork).
- Given a migration adding an enum value and using it Then the add runs in its own transaction and the use in the next (DB-71).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-01a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-01a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 12/12 — pasted output.
- Bug-register rows for BP-01a (home + also) with a passing test: 100% — `bugs_for.py BP-01a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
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
