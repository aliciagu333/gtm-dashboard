# BP-09b: Ops for a static site: free hosting (staging and production), OAuth clients per environment, security headers, operator status flag, "Report a problem", privacy page
Serves: R9, R12, R23, R25, R36, R37 | Decisions: D101, D107, D108, D118, D119 | Phase: P6 | Depends on: BP-09 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Hosting stays at $0 with no card anywhere: static files only on Cloudflare Pages' free plan; no Functions, Workers or paid add-ons (R37, D118).
- Staging and production are separate sites with separate Google OAuth clients; staging can only send to Alicia's test addresses (BR-6).
- Only CI deploys, only from protected `main`, with production gated by green CI on protected `main` (Alicia delegated the click, D421); a bad deploy can be rolled back in one step (SEC-51).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- ARCHITECTURE_V2_INTEGRITY §5 (verification path), §7 (trust and security), §8 (updates)
- docs/spec/BUG_PREVENTION.md §2b; rows for BP-09b; docs/DECISIONS.md D119 (free `*.pages.dev` address now)
- Cloudflare Pages docs (Git deploys, preview deployments, `_headers`, rollbacks, free-plan limits); Google OAuth consent screen and publishing status docs
Feature IDs covered: none (operations for every feature). Guardrail IDs enforced: none directly (GC-I2 operator level re-tested).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-09b`. Every printed row becomes a test or an ops check, committed and tagged before the setup. Key rows: SEC-51 (malicious or broken deploy), SEC-27 (preview deploys never use the production OAuth client or send real email), EM-20 (Testing-status sign-ins expire after 7 days: production uses "In production" status), EM-24 (the 100-founder cap before Google verification, shown on an internal status line), DB-75 (sample data never mixes with real data), CC-28 (Alicia's review before each production deploy).
</bug_guards>

<objective>
The website is live on a free address for staging and production, deploys only through CI, can be rolled back in one click, and gives founders a safe way to report a problem without sharing their data.
</objective>

<scope>
In:
- **Human tasks (Alicia), each its own step:** a free Cloudflare account (no card) and a Cloudflare API token scoped to Pages edit plus the account id, stored as repository secrets, with GitHub environments `staging` and `production` (no required reviewer, D421); the two Direct Upload Pages projects (staging, production; not Git-connected, so nothing deploys except through CI) are created by the pipeline if missing; a second Google OAuth client for production with the production address; consent screen set to "In production" (unverified, personal use) for production.
- Deploy pipeline in its own file `.github/workflows/deploy.yml` (not `ci.yml`, which the CI-sharding change edits; D420): it starts only from a successful `main` CI run on the same commit (it does not repeat `verify:full`), builds the static export per environment, deploys staging on every merge and production to production only from a green `main` run through the GitHub `production` environment, which has no required reviewer by Alicia's decision (D421); the first production deploy and any deploy that changes `status.json` still print a plain deploy summary; preview deployments use the staging build settings; one-click rollback documented. Deploy with a pinned `wrangler` devDependency (or the Direct Upload API) and any third-party action pinned by commit SHA, under the same supply-chain rules as `ci.yml`. Until Alicia has done steps 2–3 (needs-alicia issue #19), the deploy job is skipped when the Cloudflare secrets are absent and the pipeline is tested with `wrangler` stubbed; once the secrets exist, the pipeline creates the two Pages projects if missing (`wrangler pages project create gtm-dashboard --production-branch main` and `gtm-dashboard-staging`, Direct Upload, D421) (workflow structure, ordering, approval gate, rollback script against a fake Pages API); the two live gates (real staging deploy; sign-in on each site) are re-run when #19 closes. BUILD_LOG records "passing; live deploy gates pending #19", and that does not block BP-10 onward (D420).
- `_headers` per environment (D420): `public/_headers` stays committed and equal to `headersFile()`'s default output (the locked SEC-29 test asserts that); the per-environment variants are written only to `out/_headers` at build, the way `tooling/csp-inject.mjs` already does. Contents: CSP allowlist, Trusted Types, HSTS, nosniff, Referrer-Policy, Permissions-Policy, and on staging and previews also `X-Robots-Tag: noindex`; CI checks the deployed headers.
- Operator status flag (GC-I2 operator level): `status.json` on the site (`{"sending": "on" | "off", "message": …, "google_consent_status": …, "google_users": …, "google_verification": …}`), read by one shared helper `src/lib/ops/operator-status.ts` (cache "no-store", bypassing the service worker, schema-validated, a malformed file counts as unreachable) before every send and at least every 60 s during a send session; if it can't be fetched, sending stops (fail closed). BP-09b wires the helper into BP-03e's send-session start (it refuses to start when the flag is off or unreachable); BP-12a calls the same helper as the first `canSend` check. Alicia flips it by a one-line commit.
- Google limits without a server (D420): nothing counts founders (no analytics, D118), so Alicia types `google_users` (from the Google Cloud console's user count) and `google_consent_status` / `google_verification` into `status.json`. A CI ops check on the production deploy fails with a plain message when `google_consent_status` is not `in_production` (EM-20), and warns at `google_users` ≥ 90 while `google_verification` is not `verified` (EM-24); the same line is written to the deploy job summary as the internal status line. No page shows it to founders.
- "Report a problem": collects the app version, browser, the redacted diagnostics log (BP-01a) and the founder's description, shows it for review, then opens a prefilled GitHub issue or copies the text — nothing is sent automatically; no data, key or token leaves without the founder seeing it. A report too long for a prefilled link (about 6 000 characters) is shortened in the link and the full text is offered through "Copy".
- Privacy page and Terms on the site, in plain words, matching "Where your data lives", already naming Anthropic (AI, with the founder's own key) and Google (sign-in, Gmail, Drive) and what each processes; BP-11 extends and re-tests this same page for SEC-49 rather than writing a second one.
- docs/ops/RUNBOOK.md: deploy, rollback, flip the sending flag, rotate the OAuth client, handle "Google suspended our client".
Out (do NOT do): any server, Functions or paid add-on; a custom domain (D119); analytics or tracking scripts.
Be ambitious inside the scope: a failed build mid-deploy, a rollback while founders have the app open, a deploy with a wrong OAuth client id.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-09b` row as failing tests or ops checks; commit and tag `bp-09b-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia, issue #19):** free Cloudflare account (no card), a Pages-edit API token and the account id stored as repository secrets, and the `staging` and `production` GitHub environments (done by Alicia 12-06; the Pages projects are created by the pipeline, D421). → Gate: CI deploys staging from `main` with wrangler; a push without passing CI deploys nothing. Steps 4–7 do not wait for this step (see the pipeline line above).
3. **Human task (Alicia):** production OAuth client with the production address; consent screen "In production" for that client (guide). → Gate: Alicia signs in on staging and production, each with its own client id.
4. CI deploy pipeline with project creation, CI-gated production and rollback. → Gate: a planted failing test blocks deploy; rollback restores the previous build.
5. Headers per environment and the deployed-headers check. → Gate: CSP and HSTS present on both sites.
6. Operator status flag read before each send session. → Gate: flag "off" stops sending within one session check.
7. "Report a problem", privacy page, Terms, runbook. → Gate: a report contains no key, token or email address.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| HELP.report | "Report a problem" → review → "Open GitHub issue" / "Copy" | Owner | Any screen | Writes a description, reviews the report, picks a way to send | GitHub issue page opens prefilled, or "Copied" | Report saved locally; audit row | Nothing to report: the description field asks for one |
| HELP.privacy | "Privacy" link in the footer | Owner and visitors | Any page | Opens it | Privacy page | None | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a merge to `main` Then CI deploys staging; Given a production deploy Then it deploys only from a green `main` run and only CI can deploy; a failing or skipped CI run deploys nothing (SEC-51, CC-28, D421).
- Given a staging or preview build Then it uses the staging OAuth client and can send only to the test-recipient list (SEC-27, BR-6).
- Given the production consent screen Then its status is "In production", so founders' sign-ins don't expire after 7 days (EM-20).
- Given each deployed site Then the response headers include the CSP allowlist, Trusted Types, HSTS, nosniff, Referrer-Policy and Permissions-Policy (SEC-50, SEC-29).
- Given `status.json` set to sending "off" When a send session starts Then nothing sends and the founder sees the operator message (GC-I2).
- Given a bad deploy When Alicia rolls back Then the previous build serves, and open apps show the update banner rather than breaking (UI-94 re-test).
- Given a problem report Then it contains the version, browser and redacted log, and no key, token, email address or prospect name (SEC-52, DB-92).
- Given `status.json` with `google_users` 90 or more and `google_verification` not `verified` Then the production deploy check warns with a plain message and the deploy summary shows "N of 100 founders"; Given `google_consent_status` not `in_production` Then the production deploy check fails (EM-24, EM-20, D420).
- Given `status.json` missing, malformed or unreachable Then sessions refuse to start and a running session stops within 60 s (GC-I2, fail closed).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-09b-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-09b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 10/10 — pasted output.
- Bug-register rows for BP-09b (home + also) with a passing test: 100% — `bugs_for.py BP-09b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-09b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
