# BP-02: App shell and shared design components
Serves: R2, R29, R30, R33 | Decisions: D84, D89, D90, D92–D96, D99, D102, D105, D107, D108, D111, D115, D118, D119 | Phase: P6 | Depends on: BP-01b (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: draft for approval (browser-first re-cut, D118, M80) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
- Style values come only from docs/design/tokens.css (via shadcn/ui themed by it): no hex codes, px font sizes or ad-hoc shadows in components. No serif or italic type, no thick left-edge accent bars, at most one filled blue button per screen region.
- Anything needed to approve lives on the card or in an in-place disclosure, never only in an ⓘ.
- Every component meets WCAG 2.2 AA; color is never the only signal.
- The site is static and installable: security headers (strict CSP, Trusted Types) ship with it, and an update never reloads by itself or runs new code against an old tab's data.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references", then:
- docs/design/STYLE_TOKENS.md "The rules for builders"; docs/design/tokens.css; docs/design/style-preview-v11.html (the visual reference for every component)
- docs/design/UI_COPY.md §1 Three layers, §3 Rules, §4 Patterns, §6 Review checklist
- docs/design/SCREENS_SPEC.md §0 Roles, §1 Today (section order and empty behaviour only), §7 Role variants (workspace switcher), §8 Shared rules for build
- docs/design/DESIGN_V2.md §3 Three screens, §5c Read less
- docs/design/PERMISSIONS.md (which rail items and actions each role sees)
Feature IDs covered: F-S1-11 (Must), F-X-01, F-X-02, F-X-03, F-X-04, F-X-05, F-X-11, F-X-12, F-X-13. Guardrail IDs enforced: none.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-02`. Every printed row becomes a test committed before the code. Key rows that shape the design:
- UI-38, CC-11, UI-83: every control carries `data-contract` and a registry entry; the BP-00a control inventory runs for every role on every route and the gallery.
- UI-80, UI-84, UI-35: e2e runs on the production build, waits for hydration before interacting, and fails on any console error, hydration warning or failed request.
- UI-34, UI-36: no invalid nesting, no random or browser-only values during render (dates and IDs are stable on server and client).
- UI-44, UI-77, UI-71, UI-72, UI-73: the status line announces outcomes, nothing is hidden behind sticky bars or toasts, 24×24 targets, 320 px reflow.
- UI-02, UI-03: after a deploy, an old open tab gets a plain "A new version is ready. Reload" message instead of a dead button.
- SEC-11, SEC-29: content security policy with `script-src 'self'` plus SHA-256 hashes of any inline scripts generated at build time into `_headers` (a static site cannot issue per-request nonces), frame-ancestors none, and the standard security headers.
- AI-31, SEC-10: model output, reply bodies and scraped text render as plain text through one component; no HTML or remote images.
- UI-92: performance budgets on the production build with seeded volume become a rung of `verify:full` here.
- UI-76, UI-07, UI-55 (standing): every drag action has a button alternative; Back and Forward restore the right state.
</bug_guards>

<objective>
Every later screen is assembled from one tested set of shell and components, so accessibility, calm visual rules and the three-layer wording hold everywhere without being rebuilt.
</objective>

<scope>
In:
- App shell: left rail (Today · Accounts · Meetings · Settings), workspace name with a role badge in words, workspace switcher component, page title "{Workspace} · Today", hidden h1 per page; bottom tab bar under 860 px; layouts at ≤480 px per SCREENS_SPEC §8.
- Today page skeleton in the SCREENS_SPEC §1 order with sections hidden when empty and Needs you showing "All clear".
- Components: glance cell (label, number, status line with icon, one action, ⓘ); status word with color + icon (fixed words); Decision panel; Evidence list with source chips; disclosures "Show sequence" and "All 10 criteria" (in place, aria-expanded); ⓘ definition; "Do first" pill; empty state (status, teach in place, one action); Undo toast plus one `role="status"` line; activity log; chart frame with "View as table" (Recharts accessibilityLayer on); table that stacks into labelled rows; meeting card labels "Say this" / Background.
- A term dictionary (`term('sequence')` etc., UI_COPY §3 rule 10) so plain-language mode (F-S9-09, BP-04b, D111) can switch words later without touching screens.
- A non-production component gallery route showing every component in every state, used by the axe and reflow tests.
- Undo framework: reversible actions register an undo handler and write an audit row (BP-01a). The activity log shows the caller's visible actions;
- CI lints: tokens only (stylelint), no `font-style: italic` or serif families, no left border wider than 1px, no raw hex in components.
- The plain-text renderer for untrusted or model-written text (rail BR-8); security headers and CSP; the new-version banner.
- Contract registry entries and `data-contract` attributes for every shell and gallery control.
- Installable app ("light download"): web app manifest, icons, service worker with versioned caches; install prompt; persistent-storage request after install (BP-01a function).
- Safe updates (ARCHITECTURE_V2_INTEGRITY §8): "Update ready — back up & reload" banner after BP-01b's backup; never auto-reload while editing; an old tab that sees a newer schema goes read-only and asks to reload.
- Security headers file for the host (`public/_headers`): Content-Security-Policy allowing only self, api.anthropic.com, Google sign-in and APIs, dns.google; Trusted Types; HSTS; nosniff; Referrer-Policy; Permissions-Policy. One plain-text renderer for all untrusted text.
- The header "Saved · Backed up" chip from BP-01b placed in the shell.
- Site address guard (DB-115): the build carries its permanent address; a mismatch shows the guided "we moved" screen instead of an empty workspace.
Out (do NOT do): real data on Today, accounts, queue or meetings (their own prompts); multi-workspace switching behaviour and Viewer home (BP-32); ⌘K menu and "?" sheet (BP-24); plain-language mode toggle (BP-04b); visual polish beyond tokens.css (pre-launch pass, D85).
Be ambitious inside the scope: handle empty, error and edge states, not just the happy path.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-02` row as failing tests; commit and tag `bp-02-tests-first`. → Gate: all fail for the right reason.
2. Install shadcn/ui themed by tokens.css; load Geist and JetBrains Mono as tokens.css does. → Gate: gallery renders with tokens only; stylelint passes.
3. Shell: rail, role badge, switcher component, mobile tab bar, page titles, hidden h1, focus outline, reduced motion. Rail items per role come from one permissions map that matches PERMISSIONS.md. → Gate: role test passes for the Owner; other roles' rail items stay in the permissions map for BP-32.
4. Components in the Scope list, each matching style-preview-v11.html, each in the gallery with empty, loading, error and long-text states. → Gate: each component has a gallery entry and a unit test.
5. Disclosures and ⓘ: keyboard, click, tap, hover, focus; Esc closes ⓘ; ≥24×24 px targets; ⓘ tied with aria-describedby. → Gate: keyboard e2e passes.
6. Undo framework + `role="status"` line + activity log. → Gate: undo test passes and writes audit rows.
7. Chart frame with "View as table" and the stacking table. → Gate: toggle test passes; the table holds the same numbers as the chart.
8. Today skeleton with SCREENS_SPEC §1 order and empty behaviour; term dictionary. → Gate: empty workspace shows only header and "All clear".
9. CI: axe on every gallery state and page; reflow at 320 px and 200% zoom on the queue card, approval card and kit card; the four style lints with failing fixtures. → Gate: all pass; each lint fails on its fixture.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SHELL.rail.today / .accounts / .meetings / .settings | Rail links | Per PERMISSIONS (Viewer: no Settings) | Signed in | Clicks or presses Enter | That page; page title and hidden h1 update; rail item marked current | None | Forbidden route typed in the address bar: "You don't have access" page, no data |
| SHELL.tabbar.* | Bottom tab bar (under 860 px) | Same as rail | Narrow screen | Taps a tab | Same as rail | None | Same as rail |
| SHELL.switcher | Workspace switcher component (gallery only; switching data is BP-32 SWITCH.ws) | All roles | Gallery entry with one and with two workspace names | Opens it | Lists the names; one workspace shows the name only, no control | None (gallery) | One workspace: name only, no control |
| SHELL.newversion.reload | "Reload" on the new-version banner | All | A deploy happened while the tab was open | Presses Reload | Fresh page, no lost input warning skipped | None | – |
| CMP.disclosure.sequence / .criteria | "Show sequence" / "All 10 criteria" | Per card | Card shown | Click, Enter or Space | Expands in place; aria-expanded true; focus stays | None | Long content: scrolls inside, no layout break at 320 px |
| CMP.info | ⓘ | All | Card shown | Click, tap, hover or focus | Definition ≤35 words; Esc closes; focus returns | None | – |
| CMP.undo | "Undo" in the toast | User who did the action | Reversible action just done | Presses Undo before it closes (stays until dismissed or focus leaves) | Previous state; status line announces "Undone" | Both actions in the activity log | Too late (already irreversible): plain message, no change |
| CMP.chart.table | "View as table" | All | Chart shown | Presses it | Table with the same values | None | No data: empty state |
| CMP.empty.action | Empty-state action | Per list | List empty | Presses the action | Goes where the action says | Per action | – |
| CMP.activity.open | "Activity" link (in Settings and the user menu) | All signed-in roles | Signed in | Presses it | Activity log: newest first, plain words; the Owner sees all | None | Empty: empty state |
| CMP.toast.close | Toast close (×) | User who triggered it | Toast shown | Presses × or Esc | Toast closes; focus returns to where it was | None | – |
| CMP.glance.action | Glance-cell action (button or text link) | Per cell | Gallery glance strip | Presses it | Goes to the cell's target | None | Empty cell: shows "All clear" with no action |
| GALLERY.demo_reversible | Gallery-only reversible demo action ("Mark as read") | Gallery (non-production) | Gallery item unread | Presses it | Item marked; Undo toast | Demo row updated; audit row | Used only to prove Undo; absent in production |
| SHELL.signout | "Sign out" in the user menu | All signed-in roles | Signed in | Presses it | Sign-in page | Session ended; audit row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the Owner When the shell loads Then the rail shows exactly the items the permissions matrix allows the Owner, and every action this prompt adds (navigate, switch workspace, sign out, Undo, disclosures, chart table) has a visible control (F-S1-11).
- Given a width under 860 px When the shell loads Then a bottom tab bar replaces the rail; at 320 px and 200% zoom the queue, approval and kit cards need no horizontal scroll (F-S1-11, F-X-11).
- Given every gallery state When axe runs Then 0 violations; and a keyboard-only user can reach and use every control with a visible 2 px focus outline (F-X-01).
- Given any chart When "View as table" is pressed Then a table with the same values appears (F-X-02).
- Given the gallery copy When the UI_COPY §6 checklist runs Then the automated items pass (word counts, banned codes and "·" chains, status words, one primary button per region) and the manual items (say it once, plain language) are recorded with screenshots in BUILD_LOG (F-X-03).
- Given an ⓘ When opened by click, tap, hover or focus Then it shows ≤35 words, closes on Esc, is ≥24×24 px, and its text does not repeat its label (F-X-12).
- Given an approval card When rendered Then it shows the labels "Decision" and Evidence, and the "Show sequence" and "All 10 criteria" disclosures expand in place with aria-expanded toggling (F-X-13).
- Given a reversible action When it is done Then an Undo toast appears, Undo restores the previous state, and both appear in the activity log (F-X-04).
- Given any list with no items When rendered Then it shows status, a teaching line and one action (F-X-05).
- Given a component that uses a raw hex color, italic or serif type, or a left border wider than 1px When CI runs Then CI fails.
- Given a reply or scraped text containing HTML, a script or a markdown image When rendered Then it shows as plain text and no request leaves the page (AI-31, rail BR-8).
- Given tab A on the old version and tab B applying an update with a migration Then tab A shows "Update ready, reload" and cannot write (UI-94).
- Given an update arriving while the founder is editing a draft Then nothing reloads, the text is kept and the banner waits for their click (UI-95).
- Given an XSS payload in every untrusted field of the gallery fixtures Then no script runs and the CSP violation count is 0 (SEC-50, SEC-10).
- Given the built site Then the security headers file contains the CSP allowlist, HSTS, nosniff, Referrer-Policy and Permissions-Policy (SEC-29, SEC-11).
- Given the installable app on Chromium Then the manifest is valid, it installs, and opens offline to the last screen with data intact.
- Given the site opened from a different address than its permanent one Then the guided "we moved" screen shows, not an empty workspace (DB-115).
- Given every route and driven state as every role When the control inventory runs Then 0 controls lack a contract or a proven act → database test (rail BR-2).
- Given the seeded volume When the performance rung runs Then the budgets hold for the shell and gallery (UI-92).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-02-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-02 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 19/19 — pasted output.
- Bug-register rows for BP-02 (home + also) with a passing test: 100% — `bugs_for.py BP-02 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-02-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
