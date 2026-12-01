# BP-01b: Sign-in, session refresh and the shared action wrapper
Serves: R1, R9, R12, R23 | Decisions: D105, D107, D108, D115 | Phase: P6 | Depends on: BP-01a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M65, D110), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Mail scanners open links: no link may sign anyone in, accept anything or change data by being opened (GET); only a button press (POST) does.
- Authorization lives in the shared action wrapper and RLS, never only in `proxy.ts` and never in what the UI hides.
- The repo is public: secrets only in `.env.local` and Vault.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/FEATURES.md row F-S1-01; docs/design/PERMISSIONS.md (all action rows: they become the permissions map)
- docs/spec/DATA_MODEL.md §1, §3a (memberships), §6, §7
- docs/spec/BUG_PREVENTION.md §2 rails BR-3, BR-11; docs/DECISIONS.md D107 (sign-in by email code), D108
Feature IDs covered: F-S1-01. Guardrail IDs enforced: none (the wrapper enforces every later GC- rule's role checks).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-01b`. Every printed row becomes a test, committed and tagged before the code. Key rows:
- DB-50, UI-29, SEC-13, UI-28: sign-in uses a 6-digit email code; the email link opens a page with a "Sign in" button; a scanner's GET or HEAD consumes nothing.
- DB-51, DB-53, DB-54, DB-55, SEC-12: link opened on another device still works through the code; rate limits shown as plain wait times; exact redirect allowlist; `next` accepts same-origin paths only.
- DB-56, UI-24, SEC-05, SEC-06, SEC-07: server code verifies the user with `getClaims()`/`getUser()`, never `getSession()` alone; actions reject cross-origin and `Origin: null` requests.
- UI-23, UI-25, UI-26, UI-27, DB-57, DB-58, SEC-28: session refresh follows the current @supabase/ssr pattern in Next 16 `proxy.ts`; no response that sets a cookie is cacheable; cookie flags Secure, HttpOnly, SameSite.
- DB-59, SEC-41, DB-82: passkeys are optional behind a setting (Supabase passkeys are beta; spike first, rail BR-11); manual identity linking stays off.
- UI-13: actions return typed results (expected errors returned, not thrown), so a production build never shows a silent failure.
- DB-52 is homed in BP-09b (custom email sender before beta); locally, emails go to the Supabase mail catcher.
</bug_guards>

<objective>
A founder signs in with a code that mail scanners cannot use up, and every later state change runs through one tested wrapper that checks who the user is, their workspace and their role.
</objective>

<scope>
In:
- Sign-in: email field → 6-digit code; email link page with a "Sign in" button; "Send a new code"; optional passkey behind a setting; paste and password managers allowed; exact redirect allowlist and safe `next`; signed-in landing page that says "Signed in" (the shell comes in BP-02); sign out.
- Session refresh in `proxy.ts` per the current @supabase/ssr guide; cache headers on every response that sets cookies.
- The shared action wrapper (rail BR-3) in `src/server/action.ts`: verified user, workspace membership, role from one permissions map generated from PERMISSIONS.md, idempotency key, record version check, `audit_append()`, typed result with no raw rows; origin check. Turn on the BP-00a lint that requires it and activate the mutation rung on the wrapper and permissions map.
- API test that calls every action as every role and compares with PERMISSIONS.md (grows as prompts add actions).
Out (do NOT do): app shell (BP-02); invites and setup (BP-04a); transactional sender (BP-09/BP-09b, D116); any prospect-facing email.
Be ambitious inside the scope: handle expired and reused codes, a link opened on another device, rate-limited email, passkey not supported, offline and two tabs, not just the happy path.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), every contract row (with state drivers) and every `bugs_for.py BP-01b` row as failing tests; commit and tag `bp-01b-tests-first`. → Gate: all fail for the right reason.
2. Passkey spike (rail BR-11): try Supabase passkeys in this version; if not usable, use a maintained WebAuthn library or leave passkeys off; record a D#. → Gate: decision logged.
3. Email-code sign-in, link page, resend, sign out. → Gate: sign-in e2e passes on the production build.
4. Session refresh in `proxy.ts` and cache headers. → Gate: two-tab and cached-response tests pass.
5. Action wrapper, permissions map from PERMISSIONS.md, origin check, typed results. → Gate: every-action-as-every-role test passes; lint rejects an unwrapped action fixture.
6. Accessibility of the sign-in screens. → Gate: axe 0, keyboard path, 320 px reflow.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SIGNIN.email | Email field + "Send code" | Signed-out visitor | Sign-in page | Types or pastes an email, presses Send code | "Check your email" with the address and "Send a new code" | One auth email to the mail catcher | Invalid email: message tied to the field; rate-limited: plain wait time |
| SIGNIN.resend | "Send a new code" | Signed-out visitor | Code sent | Presses it | Same screen; status line "New code sent" | One more auth email; old code invalid | Within the cooldown: shows the wait time; nothing sent |
| SIGNIN.code | Code field (6 digits) | Signed-out visitor | Code sent | Types, pastes or autofills the code | Signed in; lands on "Signed in" page | Session created; audit row "sign_in" | Wrong or expired code: message + "Send a new code"; nothing created |
| SIGNIN.link_button | "Sign in" on the email-link page | Visitor holding the link | Link opened (GET) | Presses "Sign in" | Signed in | Session created; audit row | Expired: "Send a new code"; a GET or HEAD alone creates nothing |
| SIGNIN.passkey | "Use a passkey" | Visitor, only if passkeys are on | Passkey registered | Presses it | Browser passkey prompt, then signed in | Session created; audit row | Not supported: hidden; failure: falls back to the code |
| SIGNOUT | "Sign out" | Signed-in user | Signed in | Presses it | Sign-in page | Session ended on this device; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a new user When they sign up with the 6-digit email code Then they reach the signed-in page in ≤3 screens (F-S1-01).
- Given the sign-in email When a scanner sends GET and HEAD requests to its link Then the code still works and no session is created; only pressing "Sign in" signs in (F-S1-01, DB-50).
- Given the code field When a password manager fills it or the user pastes it Then it is accepted, completion is announced, and no step needs a puzzle or memory test (WCAG 3.3.8, F-S1-01).
- Given an expired or reused code When it is entered Then a plain message offers "Send a new code", and no session is created.
- Given a `next` parameter pointing to another site When sign-in completes Then the user lands on the app's own page (SEC-12).
- Given an action built without the shared wrapper When lint runs Then it fails; Given a role the permissions map forbids When it calls an action Then it gets 403 and no data changes (rail BR-3).
- Given a request with `Origin: null` or another site's origin When it calls an action Then it is refused (SEC-07).
- Given a response that sets a session cookie When its headers are checked Then it is not cacheable (DB-58).
- Given two open tabs When the session refreshes in one Then the other stays signed in (UI-27).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-01b-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-01b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
- Bug-register rows for BP-01b (home + also) with a passing test: 100% — `bugs_for.py BP-01b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-01b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
