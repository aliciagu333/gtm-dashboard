# BP-26: Sending and reply extras: Outlook, other channels, bulk region, proposed slots, not-now, out-of-office delegate, no-show, referral, re-engagement
Serves: R3, R21, R22, R24, R36 | Decisions: D84, D101, D108, D109, D110, D115, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-25 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every new path goes through the same send gate, caps, suppression and Owner approval as email; nothing here can send without approval.
- Re-contact happens only on a new dated signal and never to a suppressed person.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S4-01, F-S4-14, F-S4-17, F-S5-04, F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11
- docs/spec/GUARDRAILS_CODE.md GC-C2, GC-C5 (re-tests); research/AG-4-replies-booking FINDINGS for reply flows
Feature IDs covered: F-S4-01 (Should: Outlook), F-S4-14, F-S4-17, F-S5-04 (Should: proposed slots), F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11. Guardrail IDs enforced: none (re-tests GC-A3, GC-C2, GC-C5, GC-D3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-26`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Outlook through the same mail adapter re-runs every BP-03e to BP-13 mail row against an Outlook fake. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Founders on Outlook, founders who sell through events and intros, and agencies get the same safe flow — and every reply type has a sensible next step that respects the prospect.
</objective>

<scope>
In:
- Outlook (F-S4-01 Should part) through the mail adapter: Microsoft sign-in in the browser (MSAL.js, a free Microsoft Entra app registration, Mail.Send + Mail.Read only), token kept in memory like Google's, the same reply checks, send gate and health rules; registering the app is a free human task for Alicia with a click-by-click guide; record a D# adding login.microsoftonline.com and graph.microsoft.com to the CSP and CI allowlist; if Entra registration, publisher verification or any Microsoft program asks for a card or payment, stop and ask Alicia (R37).
- Other channels in the setup tracker (F-S4-14): warm intros, events and dinners, group chats, demo slots, each with its own checklist and next step.
- Bulk set recipient region (F-S4-17) on selected rows.
- Two proposed slots in the prospect's time zone in meeting-request drafts (F-S5-04 Should part); the founder picks the 2 slots (no availability API, no new token or host).
- Not-now (F-S5-05): dated task; touch only on a new signal, at most every 30–45 days.
- Out-of-office (F-S5-06): pause until return (already in BP-15) plus delegate capture as a new contact suggestion.
- No-show (F-S5-07): a task within 1 hour offering 2 new slots within 48 hours, as a draft for approval.
- Referral (F-S5-08): thank, ask permission, and the referred person becomes a top-priority account the same day.
- Re-engagement (F-S5-11) for closed-lost and finished sequences on a new dated signal only (GC-C5).
Out (do NOT do): automatic sends of any kind.
Be ambitious inside the scope: an Outlook tenant blocking apps, a not-now reply then a new funding round a week later, a referral to someone already suppressed.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-26` row; commit and tag `bp-26-tests-first`. → Gate: all fail for the right reason.
2. Outlook through the adapter. → Gate: BP-03e–BP-13 mail rows pass against the Outlook fake.
3. Other channels, bulk region, proposed slots. → Gate: slots shown in the prospect's zone.
4. Not-now, OOO delegate, no-show, referral, re-engagement. → Gate: windows and signal rules hold.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| INBOX.outlook | "Connect Outlook" | Owner | Inbox step | Completes consent | Connected | Mailbox row; token in memory only (never stored or backed up) | Tenant blocks apps: plain message |
| TRACK.channel | Channel track checklist items | Owner | Setup tracker | Ticks an item | Next step shown | Tracker saved | – |
| REGION.bulk | "Set region" on selected rows | Owner | Rows selected | Picks a region | Rows updated | people.region; audit row | Mixed selection with suppressed people: they are skipped and named |
| NOTNOW.task | Not-now task actions | Owner | Not-now reply | Opens or edits the date | Task shows the window | Task row | Inside the window without a signal: re-contact refused |
| NOSHOW.slots | "Offer 2 new times" draft | Owner | No-show recorded | Reviews the draft | Draft with 2 slots in their zone | Draft needing approval | – |
| REFERRAL.accept | "Add referred person" | Owner | Referral reply | Confirms permission was asked | New top-priority account | Account and person rows | Suppressed person: refused with the reason |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given an Outlook mailbox Then it connects through the adapter with read + send only and passes the same send, capture and health tests as Gmail (F-S4-01).
- Given each other channel Then it has its own checklist and next step in the tracker (F-S4-14).
- Given 20 selected rows Then one action sets their region (F-S4-17).
- Given a meeting request Then the draft offers 2 slots in the prospect's time zone (F-S5-04).
- Given a not-now reply Then re-contact is blocked inside 30–45 days unless a new signal fires (F-S5-05).
- Given an out-of-office with a delegate named Then the sequence pauses to the return date and the delegate is suggested (F-S5-06).
- Given a missed meeting Then a task with 2 new slots within 48 hours appears within 1 hour, as a draft needing approval (F-S5-07).
- Given a referral Then the referred person appears at the top of Accounts the same day (F-S5-08).
- Given a closed-lost account Then it re-enters the queue only with a dated new signal (F-S5-11).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-26-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-26 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 9/9 — pasted output.
- Bug-register rows for BP-26 (home + also) with a passing test: 100% — `bugs_for.py BP-26 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-26-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
