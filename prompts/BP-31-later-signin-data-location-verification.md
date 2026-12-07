# BP-31: Later features 2: company sign-in and data location, Google verification of our app
Feature IDs: F-S8-11, F-S9-06. Serves: R9, R23, R36, R37 | Decisions: D109, D110, D112, D115, D118, D119 | Depends on: BP-30 (merged; may start after BP-23 because Google review takes weeks) | Recommended effort: medium (the domain sign-in check is Tier 1)
Status: approved, lean rewrite (D200)

<objective>
Companies can restrict a workspace to their own domain and see where every piece of data lives, and the app gets through Google's verification so founders don't see the "unverified app" screen.
</objective>

## Tier 1 rules this touches (verbatim)
- Spend zero dollars (R37): if any step needs a paid plan, a paid security assessment or a card, stop that step, record the exact cost and the alternative in a D#, open a `needs-alicia` issue, and keep building everything else.
- Company sign-in uses the founder's own Google Workspace account; no Microsoft sign-in, no SAML server, no hosted region (D118, D640).
- Domain check (D640): the `hd` Google returns must equal the domain and the email must be verified; email domain alone never admits anyone; an account without `hd` (personal Gmail) is refused; a refusal discards the token and opens no database and reads no Drive.
- One founder per workspace (D118).

## Must work
1. "Only allow accounts from {domain}" in `settings_local` and the backup header, checked on every Google sign-in; the Owner's own account must match when turning it on. Plain errors when a company blocks the app. A guide for Workspace admins to trust our client ID.
2. "Where your data lives" (one existing list, now generated from `src/lib/data-location/stores.ts`): this device, the founder's Google Drive, Gmail, Anthropic (with the founder's key; link Anthropic's current data-handling terms). Every CSP connect/script/frame/font host must appear as a store written to or "loads only, sends nothing"; a test diffs the registry against CSP and storage adapters both ways. "Export to move" instead of region switching. Open a GitHub issue to bundle fonts.
3. Google verification materials (F-S9-06, D642): privacy page with Limited Use statement and the note that reply text goes to Anthropic only from the founder's own browser with their own key; the `drive.file` scope is added once BP-32 ships, scope justification per scope, demo video script, domain checks, pre-submission checklist, the in-app "unverified app" explainer kept until approval; a runbook for the hand-edited test-user list (never commit a test user's address) and a plain in-app message for the 101st user.
4. **Human step (Alicia), opened as a `needs-alicia` issue at the start:** submit the verification request in Google Cloud console (click-by-click guide; free). If Google needs a paid domain (about $10 a year, D119) or a paid assessment, stop that step, record the cost in a D# and ask. The product works for up to 100 test users meanwhile.


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- SIGNIN.domain (Owner's own account not on that domain: refused). DATA.where is Tier 2.

<acceptance_tests>
- Given a workspace restricted to a domain When another domain, a personal Gmail, an on-domain email whose `hd` is not the domain, or an unverified email signs in Then it is refused with a plain reason and nothing is loaded (D640). [Tier 1]
- Given "Where your data lives" Then it lists every store the app writes to and no other; a planted extra store fails the test.
- Given the verification checklist Then the privacy page, scope justifications and homepage checks pass against the live site.
- Given a step that would need payment Then it is not started and a D# plus `needs-alicia` issue exist (R37).
</acceptance_tests>

## Out of scope
Paying for anything; SAML; multi-region hosting; anything that weakens an existing guardrail; compliance review and agency billing (BP-33). Rare cases (alias-domain account, Google asking for changes after submission) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-31` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-31`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D640-D649). Log to docs/build-log/BP-31.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
