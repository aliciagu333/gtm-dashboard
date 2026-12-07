# gtm-dashboard

Open-source, self-learning outbound GTM dashboard for any founder. Demo founder: Lane (docs.getonlane.com). Owner: Alicia Gu (non-technical; explain in plain language).

## CRITICAL
- Read docs/INDEX.md first; load hot files, others only when needed.
- Never send an email, LinkedIn message or any outbound message. Drafts only; product code must route every prospect-facing send through human approval. Exceptions, each on its own code path: the reply-capture test email to the founder's own address (GC-J1), and notifications to the founder's own address through their own Gmail, which can never address a person in `people` (lint + test, D116 as amended by D118).
- $0 and no cost risk (R37, D118): the product is a static website; each founder's browser holds their database, their own AI key and their Google sign-in. Never add a server, paid service, card or vendor; ask Alicia via a D# first.
- Repo is PUBLIC: never commit private/, .env or secrets.
- "Done" requires evidence: the command and its output.
- Errors: resolve yourself with docs/STANDARDS.md §6; record the conclusion in docs/DECISIONS.md. Don't hand the user raw errors.

## Build references (source of truth, D102)
- Screens: docs/design/SCREENS_SPEC.md + DESIGN_V2.md; features: FEATURES.md; stages: STAGE_PLAYBOOKS.md; roles: PERMISSIONS.md; visual: docs/design/tokens.css (the only style values) + STYLE_TOKENS.md, reference docs/design/style-preview-v11.html; words: docs/design/UI_COPY.md (run its checklist).
- Architecture (read first): docs/spec/FOUNDATION_ZERO_COST.md + docs/spec/ARCHITECTURE_V2_INTEGRITY.md; each spec's §0 "Browser-first amendments" overrides the rest of it.
- Data: docs/spec/DATA_MODEL.md. Agents: docs/spec/AGENTS.md. Safety: docs/spec/GUARDRAILS_CODE.md (every rule has a test; never weaken). Bugs: docs/spec/BUG_PREVENTION.md (rails + register; `python3 scripts/bugs_for.py BP-NN`). Test depth: docs/TESTING_TIERS.md (D197). Learning: docs/spec/LEARNING.md. LinkedIn: docs/spec/LINKEDIN_HELPER.md.
- Fixed rules: only the workspace Owner approves sends (account sequence once + every reply; gated bulk approve; replies never bulk); the founder presses LinkedIn Send; ≤30 emails/day per mailbox (and per domain), ramp from 10; opt-outs immediate everywhere; no LinkedIn-derived data; fit shown as "Meets N of 10", never a %; untrusted text only via the quarantined extractor; no serif/italic type, no thick left accent bars, light calm design.
- Older design docs (IA, FLOWS, JOURNEY_MAP, wireframes) are history: where they conflict, the references above win.

## Definition of done (D107, two tiers from D197: docs/TESTING_TIERS.md)
- Two tiers. **Tier 1** = sending, approvals, opt-outs/suppression/footer/legal gates, AI key store + untrusted-text quarantine, backup/restore/migrations/audit log/data rights, spending cap + cost reservation, action wrapper, roles/permissions, secret scanner, every rule in GUARDRAILS_CODE.md. **Tier 2** = everything else.
- Tier 1 keeps every safeguard: tests committed **before** the code (acceptance with `@spec:` tags, bug tests for its Tier 1 register rows, a contract row + e2e asserting screen and database for every Tier 1 control), mutation testing on the safety core, full reviewer checklist.
- Tier 2: tests are written with the code (no tests-first commit, no tag); Tier 2 bug-register rows are a reviewer checklist, not tests; no per-control e2e and no "0 untested controls" rule for Tier 2 controls. Instead the founder-journey e2e (`tests/e2e/journey/founder-journey.spec.ts`, 3 browsers) is extended with each new journey step. Light review: correctness, scope, design tokens, WCAG basics.
- Change a test later only when the test itself is wrong against the prompt/specs, never to fit the code, and record the reason in a D# (D140).
- Every state change goes through the shared action wrapper; real email only on the production site (fake Gmail or Alicia's own test addresses elsewhere).
- `pnpm verify:full` passes on the current code (it writes .verify/result.json, which the Stop hook checks), including the regression of every earlier prompt. Flaky = failing until 3 of 3.
- Autonomy (D140): if a test, rail or config is wrong, fix it yourself with evidence and record a D#; never weaken a safety rule (GUARDRAILS_CODE) or remove a check. Stop for Alicia only for money/cards/paid plans (R37), creating accounts, or a step only she can do (her sign-in, her approval in an outside service).

## Workflow
- Build work = numbered prompts in prompts/ (BP-00, BP-00a, BP-01a, BP-01b, BP-02, BP-03a, BP-03d, BP-03b, BP-03c, BP-03e …; order in docs/BUILD_PLAN.md), one at a time, via the execute-build-prompt skill.
- Git (D121): each prompt on its own branch `bp-NN` from up-to-date `main`; never commit to `main`. Push the branch, open the PR with `gh pr create --fill`, wait with `gh pr checks --watch`, fix any CI failure, then `gh pr merge --merge` (never squash) and continue with the next prompt (D140).
- Lean build mode (D200): effort medium by default, high only when the prompt's main work is Tier 1. Prompts are about 800 words with inline spec excerpts; rare or extreme cases live in docs/HARDENING_BACKLOG.md (cold, after beta). Never load DECISIONS.md or BUG_PREVENTION.md whole (grep your D#/row ids; read only the Home and Also parts of `bugs_for.py` output). Pre-flight fixes only contradictions and blockers and adds no requirements. While building run `pnpm verify:fast`; run `pnpm verify:full` once before the PR; CI runs the 3-browser e2e, so do not repeat it locally. Open the PR as a draft; a PR that needs an unmerged provider stays draft (no mutation-shard runs, no red-run loops) until the provider merges. A running builder switches to a prompt's rewrite when its PR merges; finished work is not restarted. Failure: D140's 3-attempts rule (record a D#), never "stop for Alicia" except the cases in Autonomy above.
- Finish-today CI (D202): a PR run is scoped (see docs/TESTING_TIERS.md); mutation runs only by hand on main; put a test that needs an unmerged prompt in tests/ci-exclusions.json (`needsProvider`); production deploy is paused until the final check; process changes are listed in docs/BUILD_CHANGES_LOG.md (read it when a bug looks like a process change). Process freeze: no more rules/CI/docs-process PRs unless main is red.
- After each: reviewer agent → docs/build-log/BP-NN.md (include start and merge times) → git commit. Use /clear between prompts.

## Commands (toolchain pinned by BP-00a; exact versions in package.json, lockfile frozen)
- Stack: Next.js 16.4.6 static export (`output: 'export'`), React 19.3.1, TypeScript 5.9.3 strict (not 7.x: typescript-eslint peer `<6.1.0`, D123), pnpm 9.15.9, PGlite 0.5.16, Vitest 5.1.0, Playwright 1.65.1 (Chromium/WebKit/Firefox) + @axe-core/playwright, Stryker 10.1.1, fast-check 4.10.2, ESLint 10 + stylelint 18. Node 24 LTS in CI; local dev verified on Node 25. Pins are re-pinned to versions ≥14 days old and `minimumReleaseAge` is 20160 min (D127, supersedes D123's 24h floor), matching the new-package CI check.
- Install: `pnpm install` (pnpm only; `preinstall` refuses npm/yarn). pnpm is not preinstalled everywhere — enable with `corepack enable` or `npm i -g pnpm@9.15.9`.
- Dev / build: `pnpm dev` · `pnpm build` (static export to `out/`).
- Verify: `pnpm verify:fast` (lint, typecheck, unit, scanners; <3 min) · `pnpm verify:full` (whole BR-4 ladder, writes `.verify/result.json`). Set the active prompt with `pnpm verify:set-bp BP-NN`.
- Tests: `pnpm test` (unit) · `pnpm test:bugs` · `pnpm test:contracts` · db on PGlite `pnpm test:db` (BP-01a+) · e2e on three engines `pnpm e2e` · mutation `pnpm mutation` (BP-01b+).
