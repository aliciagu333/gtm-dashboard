# BP-00a: Build rails for a browser-first static app: scaffold, CI gates, hooks, verification ladder, test lock, fakes, supply chain
Serves: R12, R20, R25, R34, R37 | Decisions: D7, D34, D105, D107, D108, D115, D118 | Phase: P6 | Depends on: BP-00 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- These rails exist so later prompts cannot claim "done" without proof. Never weaken a rail to get green; a rail that blocks real work is changed only through a D# with Alicia's OK.
- The repo is public and the app has no secrets of its own: founders bring their own AI key and Google sign-in. Nothing secret in code, history, fixtures, CI logs or the built site.
- The product is a static website (no server, no paid service; R37, D118). CI fails on any server route, server action or new outside host.
- No real prospect email from any site except production; elsewhere the Gmail adapter is the fake or sends only to Alicia's allowlisted test addresses (rail BR-6, §2b).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md (including "Definition of done"), then:
- docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md §11 (test plan)
- docs/spec/BUG_PREVENTION.md §1, §2 Build rails BR-1…BR-12 with §2b browser-first amendments, §3 Known limits
- .claude/settings.json and .claude/hooks/*.py (lock_tests, verify_stop, fingerprint, block_config_change), .claude/agents/reviewer.md, .claude/skills/execute-build-prompt/SKILL.md. These are written and locked: you cannot edit them (rail BR-5). You build the toolchain they call. If one is wrong for the toolchain, stop, record a D# with evidence and ask Alicia (the planning chat fixes it).
- research/AG-23-bug-prevention/AUDIT.md (why each rail exists)
- docs/DECISIONS.md D105 (conventions), D107 (rails), D118 (browser-first, $0)
Bootstrap (D122): `pnpm verify:set-bp` doesn't exist yet, so at the start write `BP-00a` into `.verify/current_bp` directly (create `.verify/`); once step 8 builds the script, use it. Work on branch `bp-00a` (D121).
Feature IDs covered: none (rails for every feature). Guardrail IDs enforced: none directly (GC tests run inside these rails).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-00a`. Every printed row (CC- and SEC- rows: claimed-done, weakened tests, over-mocking, hallucinated packages, regressions, naming drift, TODO stubs, secrets, pinned Actions, fresh malicious packages, preview leaks, stack traces) becomes a test or a CI check, written and committed before the rails code. Key rows: CC-01, CC-03, CC-05, CC-07, CC-08, CC-25 (clock injection), CC-26, CC-27, CC-30, CC-34 (@spec tags), CC-35 (three browser engines), CC-36 (fakes match real responses), SEC-20, SEC-23, SEC-25.
</bug_guards>

<objective>
Every later prompt runs inside an automatic proof system: tests are written first and locked, `pnpm verify:full` climbs the whole verification ladder on a production build, and CI blocks anything unproven, unsafe or regressed.
</objective>

<scope>
In:
- Scaffold: Next.js latest stable as a static export (`output: 'export'`, no server routes or actions; record the exact version), TypeScript strict, pnpm with a committed lockfile, PGlite (`@electric-sql/pglite`) with a Node test harness for the database rung, Vitest, Playwright running Chromium, WebKit and Firefox with @axe-core/playwright, Stryker (TypeScript), fast-check, ESLint + stylelint.
- Fakes for every outside service: fake Gmail (send, history, search, labels, errors), fake Drive appDataFolder (upload, list, download, quota errors), fake Google sign-in (token expiry, popup blocked, partial scopes, admin block), fake Anthropic (usage fields, 429/529, refusal, truncation, web search/fetch results). Each fake has contract tests against recorded real responses in `tests/contracts/recorded/` (CC-36).
- Scripts: `verify:fast` (lint, typecheck, unit, focused/skipped-test ban, TODO/FIXME/stub ban in src/, `Stryker disable` ban, secret scan, and a check that the `verify:*` entries in package.json equal `tooling/verify-scripts.lock.json`) and `verify:full` (the BR-4 ladder in docs/spec/BUG_PREVENTION.md §2, in that order). `verify:full` writes `.verify/result.json` with `fingerprint` (from `python3 .claude/hooks/fingerprint.py`), `failed`, `summary`, per-rung counts and `inactive_rungs_after_activation`.
- `tooling/rungs.json`: each rung with the prompt that activates it (database on PGlite → BP-01a; e2e on three engines → BP-01b; control inventory → BP-02; mutation → BP-01b; bug tests → BP-00a; performance → BP-02; founder-day → BP-10). After the activating prompt is logged passing, a rung that reports "not applicable" or runs 0 tests fails.
- `tooling/mutation-scope.json`: the safety-core list (action wrapper, permissions map, canSend and each check, send outbox and Gmail send adapter, backup verifier and restore chooser, sending lock, suppression, cost reservation, QX validator, quote checker, region gate, footer builder, opt-out reply net), each glob with its activating prompt; a glob matching no file after activation fails. Plus the SQL mutation script on PGlite (constraints and triggers dropped in a scratch database; every mutation must turn a test red), active from BP-01a.
- Control-inventory harness (rail BR-2): routes from the `app/` folder; state drivers per contract row; Playwright fixtures `act(contractId)` (clicks or fills via `[data-contract=…]` and records the ID) and `expectDb(...)` / `expectNoDataChange()`; a script that generates `tests/contracts/registry.json` from the prompt's `<interaction_contract>` table at the tests-first commit; per-role visible-control set compared with the contract's "Roles that see it"; ESLint jsx-a11y `no-static-element-interactions` and `click-events-have-key-events`. Coverage counts only IDs exercised through `act()` then a database assertion in a passing test.
- Test traceability (CC-34): every acceptance assertion carries `@spec:` naming the prompt test or doc line; a check fails on any acceptance test without a resolvable tag.
- Clock injection (CC-25): one clock module that tests can freeze; lint bans `Date.now()` and `new Date()` outside it in src/.
- Bug-test convention: `tests/bugs/<ID>.test.ts` (database bugs run on PGlite); a check script lists every row from `scripts/bugs_for.py` for prompts already marked passing in BUILD_LOG and fails if a test file is missing.
- Environment isolation (BR-6): `APP_ENV` (development / staging / production) baked into each build and checked at boot against the site address and the Google OAuth client id; outside production the Gmail adapter sends only to `tooling/test-recipients.json` (Alicia's own addresses); `.env.example` with placeholders only.
- Site checks: a CI step fails if the build contains a server route or action, a call to a host outside the CSP allowlist (self, api.anthropic.com, Google sign-in/APIs, dns.google), or a string shaped like a key (`sk-ant-`, `AIza`).
- Locking the rails: when this prompt passes, create the git tag `rails-locked`; from then on the hook blocks edits to `.github/`, `tooling/` and the test-runner configs. CI computes a hash manifest of `tests/` and `tooling/rail-fixtures/` at each `bp-NN-tests-first` tag and fails if a file from an earlier tag changed. **Human task (Alicia):** step 10.
- CI (GitHub Actions): every action pinned to a full commit SHA, `permissions: contents: read` by default, no `pull_request_target` or `workflow_run` on untrusted code, `pnpm install --frozen-lockfile --ignore-scripts` (allowlist packages that truly need scripts), gitleaks on the diff and history, dependency audit, a new-package check (the package exists on the npm registry, is at least 14 days old, is on the approved list in `tooling/approved-packages.json`, and matches the name in the prompt), Playwright traces uploaded with secrets masked, all three browser engines in CI, `verify:full` required for merge.
- Production error pages show no stack traces or secrets.
- Prompt tracking for the hooks: `pnpm verify:set-bp BP-NN` writes `.verify/current_bp` (the prompt in progress, read by the Stop hook and the execute-build-prompt skill); the Stop hook's `.verify/FAILING` marker is listed in `.gitignore` with the rest of `.verify/`. `.claude/settings.json` and `.claude/hooks/*.py` already exist (installed by Alicia, D108) and are read-only for Claude Code.
- Hooks: confirm the PreToolUse test lock and the Stop hook (`.claude/hooks/*.py`) work with this toolchain; add `verify:fast` timing under 3 minutes.
Out (do NOT do): any product table, sign-in, page or job (BP-01a onwards); real accounts or keys; any server, paid service or new outside host; any change that lets a later prompt skip a rung.
Be ambitious inside the scope: prove each rail actually blocks a planted violation, not just that it runs on clean code.
</scope>

<steps>
1. Tests first: write the checks for every bug_guards row and for each acceptance test below as failing fixtures (planted violations) in `tooling/rail-fixtures/`; commit and tag `bp-00a-tests-first`. → Gate: each fixture fails the rail it targets once the rail exists.
2. Scaffold the app and toolchain with exact versions; record them in CLAUDE.md "Commands". → Gate: `pnpm build` and an empty test of each kind pass.
3. `verify:fast` and `verify:full` with named rungs and "not applicable yet" reporting. → Gate: both run end to end on the empty app.
4. Control-inventory harness + contract registry + bug-test presence check. → Gate: a planted button without `data-contract` fails; a contract ID without a test fails.
5. Environment isolation and production error pages. → Gate: boot with a production key in preview fails; an error page shows no stack trace.
6. CI workflow with SHA pinning, least privilege, frozen lockfile, ignore-scripts, gitleaks, audit, new-package check. → Gate: each planted violation fails CI.
7. Hooks against the real toolchain (demonstrate, do not edit them): test lock and Stop hook. → Gate: editing a committed file in tests/acceptance (by Edit, by `sed -i`, and with different letter case) is blocked; saying "done" without a fresh `.verify/result.json` is blocked, a question to Alicia is not, and after 3 blocks the hook writes a FAILING row itself.
8. `verify:set-bp`, `.verify/current_bp` and `.verify/FAILING` handling. → Gate: the Stop hook reads the current prompt; FAILING is ignored by git.
9. Write CLAUDE.md "Commands" (install, dev, verify:fast, verify:full, e2e on three engines, db test on PGlite, mutation, static export) and update docs/BUILD_LOG.md header to include "tests-first commit". → Gate: validator PASS.
10. Commit a `CODEOWNERS` file listing `tests/**`, `tooling/**`, `.github/**` and `.claude/**` for @aliciagu333 (a record only, D121). **Human task (Alicia), guided by the planning chat:** on GitHub, protect the `bp-*-tests-first` and `rails-locked` tags (no moving or deleting), require the CI check and a pull request on `main` (no direct pushes), and leave "Require review from Code Owners" OFF (D121). → Gate: pushing a moved tag is refused; a PR without passing CI can't merge; a direct push to `main` is refused.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI in this prompt. The harness is proven with planted fixtures (step 4).
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a planted test using `.only` or `.skip`, or `expect(true)` with no other assertion When `verify:fast` runs Then it fails (CC-05, CC-26).
- Given a planted `TODO`, `FIXME` or `throw new Error('not implemented')` in src/ When `verify:fast` runs Then it fails (CC-12).
- Given a committed file in tests/acceptance When Claude Code tries to edit it Then the PreToolUse hook blocks the edit with the BR-1 message (CC-03).
- Given a failing unit test When Claude Code says the prompt is done Then the Stop hook blocks because `.verify/result.json` is missing, stale or failing; Given a question to Alicia instead Then the stop is allowed; after 3 blocks the hook writes a FAILING row to BUILD_LOG itself (CC-01, CC-02).
- Given the same edit attempted with `sed -i`, with different letter case, or through a symlink When the hook runs Then it is blocked (CC-03).
- Given an activated rung that reports "not applicable" or runs 0 tests, or a mutation glob that matches no file after its activating prompt When `verify:full` runs Then it fails (rail BR-4).
- Given an acceptance test without an `@spec:` tag When `verify:fast` runs Then it fails (CC-34).
- Given a page with a button lacking `data-contract`, or a registry contract ID with no tagged test When the control inventory runs Then it fails and names the control (CC-11 re-test, rail BR-2).
- Given an e2e test that logs a console error or hydration warning on the production build When `verify:full` runs Then the test fails (rail BR-4).
- Given a new dependency that does not exist on npm, is under 14 days old, or is not on the approved list When CI runs Then CI fails (CC-07, SEC-25, SEC-30).
- Given a workflow using an action by tag instead of commit SHA, or `pull_request_target` When CI lints workflows Then it fails (SEC-23, SEC-24).
- Given a planted fake secret in a fixture or a `NEXT_PUBLIC_` variable named like a key When CI runs Then gitleaks or the env check fails (SEC-20, SEC-21).
- Given a staging build using the production Google OAuth client id, or a staging send to an address not in the test-recipient list When it runs Then it refuses and names the mismatch (SEC-27, JOB-11, rail BR-6).
- Given a planted server route, a fetch to an unlisted host, or an `sk-ant-` string in the built site When CI runs Then it fails (D118, SEC-50, SEC-52).
- Given any e2e test When CI runs Then it runs on Chromium, WebKit and Firefox and a failure on one engine fails the build (CC-35).
- Given a fake (Gmail, Drive, sign-in, Anthropic) whose behaviour differs from a recorded real response When the contract tests run Then they fail and name the difference (CC-36).
- Given a server error in production mode When the error page renders Then no stack trace, file path or secret appears (SEC-44).
- Given a prompt marked passing in BUILD_LOG When a bug-register row homed there has no test file Then `verify:full` fails (rail BR-4).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:fast and pnpm verify:full (rungs named; not-yet-applicable rungs listed)
- each planted fixture in tooling/rail-fixtures/ run against its rail (each must fail)
- git diff bp-00a-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-00a --check
- the hook demonstrations from step 7
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 18/18 — pasted output.
- Planted violations caught by their rail: 100% — fixture run.
- `verify:fast` duration: under 3 minutes — timing output.
</kpis>

<design_checks>
Not applicable (no product UI).
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution).
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-00a-tests-first tag in BUILD_LOG; create the rails-locked tag after the reviewer passes.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
