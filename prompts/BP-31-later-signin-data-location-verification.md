# BP-31: Later features 2: company sign-in and data location, Google verification of our app
Serves: R9, R23, R36, R37 | Decisions: D109, D110, D112, D115, D118, D119 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-30 (passing in docs/BUILD_LOG.md)
Recommended effort: medium
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Spend zero dollars (R37): if any step needs a paid plan, a paid security assessment or a card on file, stop and ask Alicia with the exact cost and the alternative; never start it.
- Company sign-in comes from the founder's own Google Workspace or Microsoft account (the identity provider their company already runs); there is no SAML server and no hosted project to pin to a region (D118).
- v1 has one founder per workspace (D118): every control here is the Owner's. The compliance review step (F-S8-09) and agency billing (F-S9-07) moved to BP-33 because they need shared workspaces.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S8-11, F-S9-06 ("test set at promotion": the tests below are that set, R36)
- Google's current OAuth app verification requirements for the scopes we use (gmail.send, gmail.readonly, drive.appdata, openid, email): which are sensitive or restricted, the 100-test-user limit, and whether a security assessment is required and who pays
- Google Workspace admin controls for third-party app access (how a company admin trusts our client ID)
Feature IDs covered: F-S8-11, F-S9-06. Guardrail IDs enforced: none (re-tests GC-A8, GC-G4, BR-6).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-31`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control and setting follows the rails in docs/spec/BUG_PREVENTION.md §2 with its §2b browser amendments.
</bug_guards>

<objective>
Larger and regulated customers can sign in with their company account, restrict a workspace to their company domain and see exactly where every piece of data lives; and the product gets through Google's verification so any founder can connect without the "unverified app" screen.
</objective>

<scope>
In:
- Company sign-in (F-S8-11): "Only allow accounts from {domain}" per workspace, checked on every Google sign-in (hosted-domain claim plus the email domain); a guide for Google Workspace admins to trust our client ID in their app access controls; plain errors when a company blocks the app.
- Data location (F-S8-11): a "Where your data lives" statement generated from the running config: this device (browser storage), the founder's Google Drive (their Google account's region), Gmail, and Anthropic for AI calls with the founder's key (with Anthropic's current data-handling terms linked); nothing on our servers because there are none; an "Export to move" path instead of region switching.
- Google verification (F-S9-06, as amended by D118): verification materials (privacy policy page on the site, scope justification per scope, demo video script, homepage and domain checks for the site's address), a pre-submission checklist, and the in-app "unverified app" explainer kept until approval; the test-user list managed while unverified (limit 100).
Out (do NOT do): paying for anything; SAML or a sign-in server; multi-region hosting; compliance review and agency billing (BP-33); anything that weakens an existing guardrail.
Be ambitious inside the scope: a founder whose company blocks unverified apps, a personal Gmail trying to join a domain-restricted workspace, the 101st test user, and Google asking for changes after submission.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-31` row as failing tests; commit and tag `bp-31-tests-first`. → Gate: all fail for the right reason.
2. Domain restriction and the Workspace-admin guide. → Gate: a wrong-domain account is refused at sign-in.
3. "Where your data lives" statement from the running config. → Gate: every store the app writes to is listed; a planted extra store fails the test.
4. Verification materials and checklist. → Gate: the checklist passes against the live site (privacy page reachable, scopes justified, homepage on the verified domain).
5. **Human task (Alicia):** submit the verification request in Google Cloud console (click-by-click guide; free). If Google requires a domain we own (about $10 a year, D119) or a paid security assessment for our scopes, stop: record the exact requirement and cost in a D# and ask Alicia (R37); the product keeps working for up to 100 test users meanwhile. → Gate: submission confirmation, or Alicia's recorded decision, in BUILD_LOG.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SIGNIN.domain | "Only allow accounts from {domain}" | Owner | Settings → Sign-in | Turns it on | Saved; current account must match | Setting; audit row | Owner's own account not on that domain: refused |
| DATA.where | "Where your data lives" | Owner | Your data page | Opens it | Each store with what it holds | None | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a workspace restricted to a domain When an account from another domain, or a personal Gmail, signs in Then it is refused with a plain reason and nothing is loaded (F-S8-11).
- Given the "Where your data lives" page Then it lists every store the app writes to (device, Drive, Gmail, Anthropic) and no other; a planted extra store makes the test fail (F-S8-11).
- Given the verification checklist Then the privacy page, scope justifications and homepage checks all pass against the live site (F-S9-06).
- Given a step that would need payment Then the build stops with a D# for Alicia and nothing is started (R37).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-31-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-31 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 5/5 — pasted output.
- Bug-register rows for BP-31 (home + also) with a passing test: 100% — `bugs_for.py BP-31 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-31-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
