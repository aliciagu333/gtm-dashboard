# BP-24: Onboarding and review extras: sample workspace, guided week, command menu, public page, tip of the day, review helpers
Serves: R1, R29, R33, R36 | Decisions: D94, D99, D110, D112, D115, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-23 (passing in docs/BUILD_LOG.md), docs/spec/EVALS.md and docs/content/TIPS.md (both exist)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Sample data is always labelled on every screen and can never be sent, approved or mixed with real data.
- Every tip of the day cites a vetted, dated source; review helpers never approve anything by themselves.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S1-03, F-S1-09, F-S1-11, F-S1-12, F-S1-14, F-S3-05, F-S3-08, F-S3-12, F-S3-13b, F-S3-16
- docs/design/SCREENS_SPEC.md §1 header (tip), §8 (sample data never contradicts itself; tip names the person who actually replied); docs/design/UI_COPY.md
- docs/content/TIPS.md (vetted tip library: 138 tips with source, date and Needs-you type; written in the P4c close-out)
Feature IDs covered: F-S1-03, F-S1-09, F-S1-11 (Should: ⌘K and ? sheet), F-S1-12, F-S1-14, F-S3-05, F-S3-08 (Should: time estimate), F-S3-12, F-S3-13b, F-S3-16. Guardrail IDs enforced: none (sample data re-tests GC-A1/A6 by being unsendable).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-24`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
New founders learn the product on a clearly labelled sample company, get one helpful nudge a day, find any action instantly, and review faster with highlights, diffs and an honest view of their own review habits.
</objective>

<scope>
In:
- Sample workspace (F-S1-03, D571): BP-01b already has an app mode `sample` (no send, no backup, its own database), so the demo company lives in that separate sample database, never as flagged rows in the real one; the mode value is single (`signed_out | sample | connected`), so a signed-in session is kept in memory while the mode is `sample` and restored on "Back to my workspace"; a signed-out visitor enters it from BP-01b's "Try with sample data" and "Clear sample data" returns them to the sign-in screen with no audit row (the sample has no log). A signed-in founder opens it from onboarding or Settings ("Try the sample company") and leaves with "Back to my workspace". A "Sample data" banner on every screen; "Clear sample data" deletes the sample database; sample data never reaches backups, exports, events, the north-star tile, lessons or the keep store, and the action wrapper refuses approve and send whenever the mode is `sample`, read from the one mode source (`src/lib/auth/mode.ts`). States stay consistent across screens (SCREENS_SPEC §8: the replies tip names the person who actually replied in the sample).
- Guided first week (F-S1-09): 7 tasks, one a day, dismissible, progress kept.
- ⌘K command menu and "?" shortcut sheet (F-S1-11 Should part), both reachable by keyboard (⌘K on Mac, Ctrl+K elsewhere, with the default prevented so Firefox's search-bar shortcut does not win) and listing only actions the role may take; the sheet reads BP-08's shortcut registry and `user_settings` remaps, so a remapped or turned-off key is shown as such.
- Public page, README and privacy policy (F-S1-12, D572): the privacy and terms pages already exist from BP-09b, so this prompt adds no second one: it adds the signed-out landing page (value in one line), the README, the privacy link on the sign-up screen, and re-tests that every email footer carries `legal_identity.privacy_url` (BP-07's footer), which defaults to the production site's `/privacy`. The privacy page names Google (the founder's own Gmail and Drive) and Anthropic (their own key) as the only places mail and AI text go (SEC-49).
- Tip of the day (F-S1-14) from docs/content/TIPS.md (D573): matches today's top Needs-you type (replies, linkedin, next24h, approve), source chip, no repeat within 30 days, off switch. CI checks structure only (the app and CI never fetch the sources): https URL, date, tier T1–T3, ≤25 words, ≥30 tips per type, a 90-day simulation with no repeat; "resolves" is checked by a hand-run `pnpm tips:check` (online, run before release and weekly), which marks a dead source `hidden` in the data file, so the tip stops showing until its source is replaced.
- Review helpers: likely-edit highlights on names, numbers and claims (F-S3-05); "today ~12 min" estimate (F-S3-08 Should part); Rejected view with reasons and filters, never deleted (F-S3-12; only BP-23's erasure removes a rejected draft); review-health panel visible to self and the Owner, saying so on screen (F-S3-13b); diff from the most similar approved draft (F-S3-16).
Out (do NOT do): any change to approval or sending.
Be ambitious inside the scope: clearing sample data while a real run is going, a tip whose source went dead, ⌘K on a 320 px screen, and highlights on very short drafts.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-24` row; commit and tag `bp-24-tests-first`. → Gate: all fail for the right reason.
2. Sample workspace and clear. → Gate: no sample row can reach a send path.
3. Guided week, ⌘K and ? sheet. → Gate: role-filtered actions only.
4. Public page, README, privacy policy. → Gate: links present everywhere required.
5. Tip of the day. → Gate: tip type matches; sources resolve; off switch works.
6. Review helpers. → Gate: highlight coverage ≥60% of edit characters on EVALS E8 (our estimate). E8 needs Alicia's 50 edited drafts (about 60 minutes, Claude never writes labels), so tests use a fixture set marked `test-fixture`, and a needs-alicia issue opens at step 1 for the real run; the real number is logged in BUILD_LOG when she does it and does not block this prompt (D574).
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| SAMPLE.clear | "Clear sample data" | Owner | Sample workspace on | Confirms | Banner gone; back in the real workspace | Sample database deleted; the real database untouched; audit row in the real log | – |
| SAMPLE.open | "Try the sample company" / "Back to my workspace" | Owner | Signed in | Presses it | Mode switches; banner shown or gone | Mode only; no real row changes | – |
| WEEK.task / WEEK.dismiss | Guided task action / "Hide guide" | Owner | Guide shown | Does the task or hides the guide | Progress updates or guide hidden | Progress saved | – |
| CMDK.open / CMDK.run | ⌘K menu and a command | Owner | Any page | Opens it, picks a command | Command runs or navigates | Per command | Forbidden commands never listed |
| HELP.sheet | "?" shortcut sheet | Owner | Any page | Presses ? | Sheet lists current keys | None | Typing in a field: ? types normally |
| TIP.source / TIP.off | Tip source chip / "Turn off tips" | Owner | Tip shown | Opens source or turns tips off | Source opens or tip hidden | Preference saved | – |
| REJECTED.filter | Rejected view filter by reason | Owner | Rejects exist | Picks a reason | Filtered list | None | None: empty state |
| DIFF.show | "Compare with similar approved draft" | Owner | Match exists | Expands | Diff shown | None | No match: control hidden |
| HEALTH.panel | Review-health panel | Owner | Reviews exist | Opens it | Accept/edit/reject %, time per review, oldest item | None | Others: not shown |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the sample workspace Then every screen shows "Sample data", and "Clear sample data" removes every sample row (F-S1-03).
- Given a sample item When anyone tries to approve or send it Then it is refused, and Given sample mode Then the next backup, export, events, north-star counts and lessons contain no sample row (F-S1-03, GC-A1, GC-A6).
- Given ⌘K on Mac and Ctrl+K on Windows and Linux, in Chromium, Firefox and WebKit Then the menu opens and the browser's own shortcut does not (F-S1-11).
- Given the guide Then it has 7 tasks, hiding it hides all, and progress is kept (F-S1-09).
- Given ⌘K as the Owner Then only allowed actions are listed and each works (F-S1-11).
- Given sign-up and every email footer Then the privacy policy is linked; the public page states the value in one line (F-S1-12).
- Given each Needs-you type Then today's tip matches it, has a structurally valid dated source, and doesn't repeat within 30 days; Given a tip marked `hidden` Then it never shows; the off switch works (F-S1-14).
- Given the EVALS edit set Then ≥60% of founder edits fall inside highlighted spans (F-S3-05).
- Given a rejected draft Then it is never deleted and can be filtered by reason (F-S3-12).
- Given the review-health panel Then it states who can see it and only they can (F-S3-13b).
- Given a draft with a similar approved draft Then the diff is shown (F-S3-16).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-24-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-24 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 11/11 — pasted output.
- Bug-register rows for BP-24 (home + also) with a passing test: 100% — `bugs_for.py BP-24 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-24-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
