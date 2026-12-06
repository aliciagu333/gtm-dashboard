# BP-14: LinkedIn helper: copy and open, Mark sent, the "LinkedIn to send" list, optional fill extension
Serves: R3, R23, R8 | Decisions: D83, D100, D101, D108, D115, D118 | Phase: P6 | Depends on: BP-13b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- No code ever presses LinkedIn's Send, clicks any LinkedIn control, sends invitations or reads data from LinkedIn; the founder presses Send.
- LinkedIn items obey the same stops as email (`canCopy`): kill switch, pause, suppression, account stopped, open reply check.
- Assisted paste is off by default, on only after the risk notice is accepted, capped at 15 a day by default, and copy-and-open always works.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/spec/LINKEDIN_HELPER.md (all sections: Recommendation, Flows (a) and (b), Keeping "founder presses Send" verifiable, Log, Daily cap, Risk notice copy, Decisions)
- docs/spec/GUARDRAILS_CODE.md GC-H1, GC-H2, GC-J2; docs/spec/DATA_MODEL.md §3c linkedin_actions, user_settings
- docs/design/SCREENS_SPEC.md §1 Needs you ("LinkedIn to send"), §3b; docs/design/FEATURES.md rows F-S4-12, F-S4-18; docs/DECISIONS.md D101 (LinkedIn URL only if founder-entered or linked from the company's own site)
Feature IDs covered: F-S4-12, F-S4-18. Guardrail IDs enforced: GC-H1, GC-H2, GC-J2.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-14`. Every printed row becomes a test, committed and tagged before the code. Key rows: SEC-37 (extension permissions limited to what LINKEDIN_HELPER lists; no `<all_urls>`), SEC-38 (messages between the app and the extension check sender and origin), SEC-39 (no innerHTML or eval; no secrets in the content script), SEC-40 (the extension never reads or sends anything from LinkedIn pages), UI-57 (clipboard or new-tab failures are shown, with a manual fallback), UI-14 (async errors caught and shown), AI-44 re-test.
</bug_guards>

<objective>
LinkedIn steps become a short list the founder works through in a minute — copy, open, paste, press Send, mark sent — with the app doing the busywork and never touching LinkedIn itself.
</objective>

<scope>
In:
- Migrations: linkedin_actions (DATA_MODEL §3c; columns from LINKEDIN_HELPER "Log": internal ids, approved-message hash, action copied/opened/pasted/marked_sent/skipped, method, extension version, daily counter, consent version and time; never page content, profile fields, URNs or thread ids) and the `li_notice_accepted_at`, `li_notice_version` and `li_daily_cap` (0–30, default 15) columns on BP-04b's `user_settings` (D174), with constraints and an upgrade fixture (BP-01a).
- "LinkedIn to send" list (SCREENS_SPEC §3b) and its Needs-you cell: person, message, "Copy message and open LinkedIn", "Mark sent", daily count against the limit.
- Copy-and-open (F-S4-12, flow (a)): clipboard written before the profile tab opens; the profile URL only from a founder-entered link or the company's own site (D101); fallback when the clipboard or pop-up is blocked.
- Mark sent (human only) moves the step to marked_sent and logs it; LinkedIn steps don't count toward the email cap. A first LinkedIn touch marked sent also moves the account `approved → in_sequence` through the guard BP-12b added (D169; test: exactly once, never for a touch only copied).
- They replied (LI.they_replied, D181): the pasted text is stored as a founder-input reply and goes through the same STOP/opt-out keyword net as email replies (EM-45, BP-11) before BP-15 triage, so a pasted "stop" suppresses the person at once and cancels their email and LinkedIn steps.
- `canCopy(item)` at render and on click (GC-J2); suppression cancels to_paste steps.
- Optional MV3 extension (F-S4-18, flow (b)), Chromium browsers only (Chrome, Edge, Brave; Safari and Firefox keep copy-and-open), distributed as a free download with a "load unpacked" guide (no Chrome Web Store, R37). How text reaches it (D181): the paste is triggered in the extension (toolbar icon or shortcut) while the founder's cursor is in the LinkedIn message box, never from a button in the app, because the app cannot see LinkedIn's focus. The app hands the approved text to the extension with `externally_connectable` limited to the app's own origin (not a permission, no host permissions, no `<all_urls>`); the extension keeps one pending message in its own storage, checks the sender origin and the daily cap, fills the focused box, and reports "pasted" back to the app, which writes the linkedin_actions row. The app sends the cap and today's count with each pending message (the app's linkedin_actions is the source of truth; the extension keeps no count of its own), and if the app tab is closed the extension queues its "pasted" report until the app next reads it. The SEC-37 test allows exactly the one `externally_connectable` manifest key, limited to the app's origin. The app shows the extension's state ("Ready: open LinkedIn and press the icon"). Off by default; risk notice copy from LINKEDIN_HELPER; fills only the message box the founder has focused; never clicks; daily cap 15 (0–30 setting); human pace; copy-and-open stays available.
- CI proof (GC-H1): static checks that no code or extension file contains click, submit, Enter or send actions against LinkedIn, plus the network recorder showing no fetch, XHR, image or script request from the app to a LinkedIn host. Opening the profile tab with `window.open(url, '_blank', 'noopener')` is a navigation the founder asked for, not an app request, so the recorder allows only that and fails on anything else.
Out (do NOT do): reading LinkedIn replies automatically (the founder pastes them via "They replied", BP-15); connection-request automation of any kind; publishing the extension to the Chrome Web Store (it has a $5 fee; R37).
Be ambitious inside the scope: blocked pop-ups, clipboard permission denied, a LinkedIn layout change, the extension installed but the notice not accepted, and an opt-out arriving while the list is open.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-14` row as failing tests; commit and tag `bp-14-tests-first`. → Gate: all fail for the right reason.
2. List, Needs-you cell, copy-and-open with fallbacks, Mark sent. → Gate: F-S4-12 tests pass.
3. `canCopy` and cancellation on suppression. → Gate: GC-J2 passes.
4. Extension with minimal permissions, notice, cap and focused-box fill. → Gate: GC-H2 passes; no click code exists.
5. CI static and network proof. → Gate: GC-H1 passes.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| LI.copy_open | "Copy message and open LinkedIn" | Owner | Approved LinkedIn step, canCopy true | Presses it | "Copied. Paste it in the message box and press Send." Profile opens in a new tab | linkedin_actions copied; step to_paste; audit row | Clipboard or pop-up blocked: message shown with "Copy" and "Open profile" separately; canCopy false: button hidden with the reason |
| LI.mark_sent | "Mark sent" | Owner | Step to_paste or pasted | Presses it | Row leaves the list; Undo | Step marked_sent; linkedin_actions; audit row | – |
| LI.they_replied | "They replied" | Owner | Step marked sent | Presses it, pastes the reply | Reply card appears (BP-15) | Reply row (founder input); account steps stop | – |
| LI.assist.enable | "Turn on assisted paste" → risk notice → "I understand" | Owner | Extension installed | Accepts | Button becomes "Paste for me" | user_settings.li_notice_accepted_at; audit row | Not installed: install instructions; declined: nothing changes |
| LI.assist.paste | "Paste for me" (extension toolbar icon or shortcut, in the LinkedIn tab) | Owner | Message box focused on LinkedIn; notice accepted; cap has room | Presses it | Text filled into the focused box; founder presses Send; the app list shows "Pasted — press Send, then Mark sent" | linkedin_actions pasted (method=extension); daily count +1 (assisted pastes only) | Box not focused: badge "Click into the message box first", nothing inserted; daily cap reached: only copy-and-open offered |
| LI.cap.set | LinkedIn daily limit (0–30) | Owner | Settings → LinkedIn | Sets and saves | New limit shown | user_settings.li_daily_cap; audit row | Out of range: refused |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given an approved LinkedIn step When "Copy message and open LinkedIn" is pressed Then the text is in the clipboard before the profile tab opens, and the founder must press Send themselves (F-S4-12).
- Given the code base and the extension When CI's static and network checks run Then no code clicks, submits or sends on LinkedIn and no request goes to LinkedIn from the app (GC-H1, F-S4-18).
- Given assisted paste not accepted When the founder looks at the list Then only copy-and-open is offered; Given paste #16 with the default cap Then only copy-and-open is offered (GC-H2).
- Given a person who unsubscribes When the list is open or reloaded Then their LinkedIn item disappears and Copy is refused if clicked from a stale tab (GC-J2).
- Given the kill switch, a pause, an account stop or an open reply check Then canCopy is false and the reason is shown (GC-J2).
- Given the clipboard permission denied or pop-ups blocked Then the founder sees what happened and separate Copy and Open buttons (UI-57).
- Given the extension Then its manifest requests only the permissions listed in LINKEDIN_HELPER, validates message origins and uses no innerHTML or eval (SEC-37, SEC-38, SEC-39).
- Given the Owner presses "They replied" on a LinkedIn step and pastes the reply Then a founder-input reply row is stored and the account's steps stop (LI.they_replied).
- Given a pasted LinkedIn reply that says "please remove me" Then the person is suppressed at once and their email and LinkedIn steps are cancelled (EM-45, GC-D1).
- Given a first LinkedIn touch Mark sent Then the account moves to in_sequence once; a touch that was only copied does not move it (DATA_MODEL §4).
- Given the app sends a message to the extension from a different origin, or the extension is asked to fill with no focused editable box Then nothing is inserted (SEC-38).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-14-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-14 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 11/11 — pasted output.
- Bug-register rows for BP-14 (home + also) with a passing test: 100% — `bugs_for.py BP-14 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-14-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
