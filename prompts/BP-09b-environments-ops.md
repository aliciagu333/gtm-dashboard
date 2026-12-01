# BP-09b: Environments, deploy and ops: staging, production, sign-in and product email, backups, monitoring
Serves: R9, R12, R23, R25, R36 | Decisions: D101, D105, D107, D108, D109, D112, D113, D114, D115, D116 | Phase: P6 | Depends on: BP-09 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Production and staging are separate projects with separate keys; preview builds never touch production data or send real email (rail BR-6).
- Every account, key and paid plan is Alicia's to create: each is its own human-task step with a click-by-click guide; keys go into the host's secret settings, never into chat or git. Tools are already chosen (D113, docs/spec/TOOL_CHOICES.md); do not ask Alicia to choose.
- Product email (sign-in codes, invites, alerts) goes only through the transactional sender, which can never address anyone in `people` (D116).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/spec/TOOL_CHOICES.md rows 3–7; docs/OPS_COST.md (caps, alerts, incident playbook)
- docs/spec/BUG_PREVENTION.md §2 BR-6, BR-9, §3 Known limits; rows for BP-09b
- docs/spec/DATA_MODEL.md §8 (retention and erasure), §7 (audit verify job)
- research/AG-12-technical-backbone/TECH_DESIGN.md §1 Stack, §5 Ops; docs/DECISIONS.md D113, D114 (Langfuse Cloud EU until self-host), D116
Feature IDs covered: none (operations for every feature). Guardrail IDs enforced: none directly.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-09b`. Every printed row becomes a test or an ops check, committed and tagged before the setup. Key rows: SEC-27 (preview deploys protected and on staging data only), DB-75 (seeds never run in production), DB-70 and DB-77 (production schema only from migrations; staging matches production config), DB-52 (custom sign-in email sender), DB-94 (key rotation plan), EM-24 (the own-app path stays under its user cap until verified), CC-28 (Alicia's review step before each production deploy), JOB-43 re-test (watchdog alerts). The restore drill, off-database suppression log and uptime checks on the unsubscribe and inbound routes are BP-13b, once those routes exist.
</bug_guards>

<objective>
The product runs on its own staging and production setups that deploy from git, can be restored to any minute, and tell a named person within minutes when something stops working.
</objective>

<scope>
In:
- Human tasks (steps 2a–2h), one account each, with a click-by-click guide and a check that never prints a secret.
- Deploy pipeline: migrations applied by CI only, in order, to staging then production; production deploy needs Alicia's click; preview deploys use staging data and the mail sink.
- Separate keys and OAuth clients per environment, checked at boot (BR-6).
- Transactional sender (Postmark) for sign-in codes, invites and product alerts, wired as Supabase custom SMTP and as the app's notifications sender (DB-52, D116), with SPF and DKIM on the app's domain.
- Backups: point-in-time restore on production (7 days).
- Monitoring: heartbeat watchdog (external) for every scheduled job; masked error tracking for app and jobs; uptime check on the app; tracing on Langfuse Cloud EU with app-side masking (D114); alerts to Alicia with a plain-language runbook in docs/ops/RUNBOOK.md.
- Key rotation plan for database, Vault and provider keys.
Out (do NOT do): product features; choosing tools; restore drill, suppression log, unsubscribe and inbound uptime checks (BP-13b); mail-provider account (BP-11a); verification-vendor account (BP-06); sending real email to prospects.
Be ambitious inside the scope: a failed migration mid-deploy, a revoked key and an alert storm.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags) and `bugs_for.py BP-09b` row as failing tests or ops checks; commit and tag `bp-09b-tests-first`. → Gate: all fail for the right reason.
2a. **Human task (Alicia):** Supabase — two projects (production, staging) on Pro; point-in-time restore (7 days) on production. → Gate: CI reaches both; PITR shows "enabled" on production.
2b. **Human task (Alicia):** Vercel Pro — project linked to the GitHub repo; Standard Protection and Vercel Authentication on previews. → Gate: an unauthenticated preview URL returns the sign-in wall.
2c. **Human task (Alicia):** Trigger.dev — production project (Hobby). → Gate: a hello job runs on staging and production.
2d. **Human task (Alicia):** Domain and DNS — the app's domain on Vercel, plus the SPF and DKIM records the transactional sender gives. → Gate: DNS check passes for both records.
2e. **Human task (Alicia):** Postmark — server for production, sandbox for staging; SMTP details into Supabase custom SMTP. → Gate: a staging code arrives from the custom sender.
2f. **Human task (Alicia):** Sentry — one project per environment, server-side scrubbing on. → Gate: a test error appears, masked.
2g. **Human task (Alicia):** Better Stack — app uptime monitor and one heartbeat per scheduled job; Langfuse Cloud EU project keys. → Gate: a paused heartbeat alerts Alicia.
2h. **Human task (Alicia):** GitHub environment secrets for staging and production. → Gate: CI shows both environments with required reviewers on production.
3. Deploy pipeline with migrations, preview protection and production approval. → Gate: a planted Studio-only change is detected as drift.
4. Transactional sender wiring and the lint that it can't address `people`. → Gate: codes and invites arrive on staging; lint passes.
5. Heartbeat watchdog, error tracking with masking, tracing masking, uptime check, runbook. → Gate: a stopped job alerts within 2× its period.
6. Key rotation plan and a test rotation on staging. → Gate: rotation without downtime.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no product UI. Ops actions are scripted and logged.
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a preview deploy Then it uses staging data, the mail sink and requires authentication to view (SEC-27).
- Given a production deploy Then migrations run from CI only, seeds never run, and the deploy waits for Alicia's approval (DB-75, DB-70, CC-28).
- Given a sign-in code requested on staging Then it arrives from the custom sender within 1 minute (DB-52).
- Given production Then point-in-time restore is enabled and a staging restore to a chosen minute succeeds (DB-101 re-test).
- Given a scheduled job's heartbeat older than 2× its period Then an alert fires with a runbook link (JOB-43).
- Given an error thrown in a job Then one masked error event is recorded with no email, name or message body (JOB-43, DB-92 re-test).
- Given a trace from a model call Then Langfuse holds hashed identifiers only, no email, name or body (D114).
- Given a key rotation on staging Then the app keeps working and old keys stop working (DB-94).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-09b-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-09b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 8/8 — pasted output.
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
