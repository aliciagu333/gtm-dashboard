# BP-14: LinkedIn helper: copy and open, Mark sent, the "LinkedIn to send" list, optional fill extension
Serves: R3, R23, R8 | Decisions: D83, D100, D101, D108, D115, D118, D490, D491 | Phase: P6 | Depends on: BP-13b (passing in docs/BUILD_LOG.md)
Recommended effort: medium (Tier 2 screens; its Tier 1 parts keep full tests)
Status: lean rewrite (D200, D491). Tier 1 tests unchanged; rare cases moved to docs/HARDENING_BACKLOG.md.

<critical>
- No code ever presses LinkedIn's Send, clicks any LinkedIn control, sends invitations or reads data from LinkedIn; the founder presses Send.
- LinkedIn items obey the same stops as email (`canCopy`): kill switch, pause, suppression, account stopped, open reply check.
- Assisted paste is off by default, on only after the risk notice is accepted, capped at 15 a day by default; copy-and-open always works.
- One founder per workspace (D118); keep other roles' rules in the permissions map for BP-32.
</critical>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-14`: it prints the Home and Also rows to test (Tier 1) or check by review (Tier 2); ignore its Standing list, CI runs those. Do not open BUG_PREVENTION.md whole.
</bug_guards>

<objective>
LinkedIn steps become a short list the founder works through in a minute — copy, open, paste, press Send, mark sent — with the app doing the busywork and never touching LinkedIn.
</objective>

<tier>
Tier 1 parts (tests first, hash in the build log, bug tests for Tier 1 rows SEC-37, SEC-38, SEC-39, SEC-40, UI-57, AI-44, contract row + e2e for every `LI.*` control because new prefixes are Tier 1 by default): `canCopy` and suppression cancellation, the extension's permissions/origin checks, the no-click/no-LinkedIn-request CI proof, the pasted-reply keyword net, the daily cap. Tier 2 parts (list layout, UI-14 error display, copy): tests written with the code, no tests-first, covered by one added step in `tests/e2e/journey/founder-journey.spec.ts`. Read only docs/spec/LINKEDIN_HELPER.md (Flows, "Keeping founder presses Send verifiable", Log, Daily cap, Risk notice copy), GUARDRAILS_CODE.md GC-H1, H2, J2 and SCREENS_SPEC.md §3b.
</tier>

<must_work>
- Migrations (with upgrade fixture): `linkedin_actions` (DATA_MODEL §3c; internal ids, approved-message hash, action copied/opened/pasted/marked_sent/skipped, method, extension version, daily counter, consent version/time; never page content, profile fields, URNs or thread ids); `li_notice_accepted_at`, `li_notice_version`, `li_daily_cap` (0–30, default 15) on BP-04b's `user_settings` (D174).
- "LinkedIn to send" list and Needs-you cell: person, message, "Copy message and open LinkedIn", "Mark sent", daily count against the limit.
- Copy-and-open: clipboard written before the profile tab opens (`window.open(url,'_blank','noopener')`); profile URL only from a founder-entered link or the company's own site (D101); if clipboard or pop-up is blocked, show what happened with separate Copy and Open buttons.
- Mark sent (founder only) moves the step to marked_sent and logs it; LinkedIn steps don't count toward the email cap; the daily LinkedIn count rises only for assisted pastes. A first LinkedIn touch marked sent moves the account `approved → in_sequence` once through BP-12b's guard (D169); a touch only copied never does.
- "They replied" (D490): pasted text is stored as a founder-input reply and goes through the same STOP keyword net as email (EM-45) before BP-15 triage, so a pasted "stop" suppresses at once and cancels email and LinkedIn steps.
- `canCopy(item)` at render and on click (GC-J2); suppression cancels to_paste steps.
- Optional MV3 extension (Chromium only: Chrome, Edge, Brave; Safari and Firefox keep copy-and-open; free "load unpacked" download, R37), off by default, risk notice from LINKEDIN_HELPER. The founder triggers the paste in the extension (toolbar icon or shortcut) with the cursor in LinkedIn's message box (D490). The app hands approved text over via `externally_connectable` limited to the app's origin (no host permissions, no `<all_urls>`; the SEC-37 test allows exactly that one manifest key); the extension checks sender origin and the cap, fills only the focused box, never clicks, reports "pasted" back (queued if the app tab is closed). The app's `linkedin_actions` is the count's source of truth (cap and today's count go with each message). The app shows the extension state.
- CI proof (GC-H1): static check that no code or extension file contains click, submit, Enter or send actions against LinkedIn, plus a network recorder showing no request from the app to a LinkedIn host (only the founder-asked `window.open` navigation is allowed).
</must_work>

<interaction_contract>
Controls (Owner only; Tier 1 by prefix, registry row + e2e checking screen and database):
| ID | Control | Then (screen; data + audit) | Error |
|---|---|---|---|
| LI.copy_open | "Copy message and open LinkedIn" | "Copied. Paste it in the message box and press Send." profile opens; linkedin_actions copied, step to_paste, audit | Clipboard/pop-up blocked: separate Copy and Open; canCopy false: hidden with reason |
| LI.mark_sent | "Mark sent" | row leaves list, Undo; step marked_sent, audit | – |
| LI.they_replied | "They replied" | reply card (BP-15); founder-input reply row, account steps stop | – |
| LI.assist.enable | "Turn on assisted paste" → notice → "I understand" | button becomes "Paste for me"; li_notice_accepted_at, audit | Not installed: instructions; declined: no change |
| LI.assist.paste | "Paste for me" (extension, in LinkedIn tab) | text in focused box, list shows "Pasted — press Send, then Mark sent"; linkedin_actions pasted (method=extension), count +1 | Box not focused: badge "Click into the message box first", nothing inserted; cap reached: only copy-and-open |
| LI.cap.set | LinkedIn daily limit (0–30, Settings → LinkedIn) | new limit shown; li_daily_cap, audit | Out of range: refused |
</interaction_contract>

<out_of_scope>
Reading LinkedIn replies automatically; connection-request automation; publishing to the Chrome Web Store ($5, R37). LinkedIn layout-change handling and other rare cases: docs/HARDENING_BACKLOG.md.
</out_of_scope>

<acceptance_tests>
- Given an approved LinkedIn step When "Copy message and open LinkedIn" is pressed Then the text is in the clipboard before the profile tab opens, and the founder must press Send themselves (F-S4-12).
- Given the code base and the extension When CI's static and network checks run Then no code clicks, submits or sends on LinkedIn and no request goes to LinkedIn from the app (GC-H1, F-S4-18).
- Given assisted paste not accepted When the founder looks at the list Then only copy-and-open is offered; Given paste #16 with the default cap Then only copy-and-open is offered (GC-H2).
- Given a person who unsubscribes When the list is open or reloaded Then their LinkedIn item disappears and Copy is refused if clicked from a stale tab (GC-J2).
- Given the kill switch, a pause, an account stop or an open reply check Then canCopy is false and the reason is shown (GC-J2).
- Given the clipboard permission denied or pop-ups blocked Then the founder sees what happened and separate Copy and Open buttons (UI-57, Tier 1 row).
- Given the extension Then its manifest requests only the permissions listed in LINKEDIN_HELPER, validates message origins and uses no innerHTML or eval (SEC-37, SEC-38, SEC-39).
- Given the Owner presses "They replied" on a LinkedIn step and pastes the reply Then a founder-input reply row is stored and the account's steps stop (LI.they_replied).
- Given a pasted LinkedIn reply that says "please remove me" Then the person is suppressed at once and their email and LinkedIn steps are cancelled (EM-45, GC-D1).
- Given a first LinkedIn touch Mark sent Then the account moves to in_sequence once; a touch that was only copied does not move it (DATA_MODEL §4).
- Given the app sends a message to the extension from a different origin, or the extension is asked to fill with no focused editable box Then nothing is inserted (SEC-38).
</acceptance_tests>

<checks>
Tier 1 parts keep: acceptance tests carry `@spec:` tags and contract rows have state drivers, all in the tests-first commit; `git diff <tests-first-hash> -- tests/acceptance tests/bugs tests/contracts tooling/rail-fixtures` shows no change after it; Tier 1 KPIs: acceptance tests passed N/N and controls without a proven contract test = 0.
Evidence in docs/build-log/BP-14.md: `pnpm verify:fast` while building; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-14 --check`; `python3 scripts/validate_context.py`. Rely on CI for 3-browser e2e. Reviewer agent in fresh context. Design: tokens.css only, UI_COPY checklist, axe 0, keyboard path, 320 px.
</checks>

<on_failure>
Docs/STANDARDS.md §6 loop: up to 3 different approaches, then a fallback that still meets the requirement, recorded as a D# from your block (D140). Never weaken a safety rule or edit a test to fit code; if a test is wrong against the spec, fix it with evidence and a D#. A prompt is never half-passed.
</on_failure>

<when_done>
Log to docs/build-log/BP-14.md (tests-first commit hash for the Tier 1 part), update docs/build_queue.json and docs/BUILD_LESSONS.md.
</when_done>
