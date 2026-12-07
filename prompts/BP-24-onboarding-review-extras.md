# BP-24: Onboarding and review extras: sample workspace, guided week, command menu, public page, tip of the day, review helpers
Serves: R1, R29, R33, R36 | Decisions: D94, D99, D110, D112, D115, D118, D571–D574, lean mode (D575) | Phase: P6b | Depends on: BP-23 (passing), docs/spec/EVALS.md, docs/content/TIPS.md
Recommended effort: medium. Mostly Tier 2; two Tier 1 pieces (sample data cannot send or leave the sample, email footer privacy link).
Status: approved; rewritten lean 2026-12-07 (D575). Rare cases in docs/HARDENING_BACKLOG.md (section BP-24).

Feature IDs covered: F-S1-03, F-S1-09, F-S1-11 (Should: ⌘K and ? sheet), F-S1-12, F-S1-14, F-S3-05, F-S3-08 (Should: time estimate), F-S3-12, F-S3-13b, F-S3-16.

<objective>
New founders learn the product on a clearly labelled sample company, get one helpful tip a day, find any action instantly, and review faster with highlights, diffs and an honest view of their review habits.

</objective>

## Tier 1 rules this touches (verbatim)
- Sample data is always labelled on every screen and can never be sent, approved or mixed with real data: the action wrapper refuses approve and send whenever the mode is `sample` (read from `src/lib/auth/mode.ts`), and sample data never reaches backups, exports, events, the north-star tile, lessons or the keep store.
- Every email footer carries `legal_identity.privacy_url` (BP-07 footer; defaults to the production `/privacy`).
- Review helpers never approve anything by themselves; this prompt changes nothing in approval or sending.
- v1 has one founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map for BP-32.

## Must work
1. Sample workspace (D571): the demo company lives in its own separate sample database (BP-01b mode `sample`), never as flagged rows in the real one. A signed-out visitor enters from "Try with sample data"; "Clear sample data" returns to sign-in, no audit row. A signed-in founder opens it from onboarding or Settings ("Try the sample company"); the signed-in session stays in memory and "Back to my workspace" restores it. "Sample data" banner on every screen; "Clear sample data" deletes the sample database and leaves the real one untouched. Sample states are consistent across screens (the replies tip names the person who actually replied in the sample).
2. Guided first week: 7 tasks, one a day, dismissible ("Hide guide"), progress kept.
3. ⌘K menu (Ctrl+K elsewhere, default prevented so Firefox's search bar does not win) and "?" shortcut sheet, both by keyboard, listing only actions the role may take; the sheet reads BP-08's shortcut registry and `user_settings` remaps (remapped or off keys shown as such). Typing "?" in a field types normally.
4. Signed-out landing page (value in one line), README, and a privacy link on the sign-up screen. Privacy and terms pages already exist (BP-09b, D572): add no second one. Privacy names Google (the founder's Gmail and Drive) and Anthropic (their own key) as the only places mail and AI text go (SEC-49).
5. Tip of the day from docs/content/TIPS.md (D573): matches today's top Needs-you type (replies, linkedin, next24h, approve), source chip, no repeat within 30 days, "Turn off tips". CI checks structure only (https URL, date, tier T1–T3, ≤25 words, ≥30 tips per type, 90-day simulation with no repeat); the app and CI never fetch sources. A hand-run `pnpm tips:check` marks a dead source `hidden`, and a hidden tip never shows.
6. Review helpers: likely-edit highlights on names, numbers and claims (F-S3-05); "today ~12 min" estimate (F-S3-08); Rejected view with reason filter, never deleted (only BP-23's erasure removes a rejected draft); review-health panel visible to self and the Owner and saying so on screen; diff against the most similar approved draft (control hidden when no match).

<bug_guards>
Run `python3 scripts/bugs_for.py BP-24` (prints only this prompt's rows). Tier 1 rows each become a test, committed before the code; Tier 2 rows are a reviewer checklist, not tests (D197).
</bug_guards>

<acceptance_tests>
Tier 1 (tests first, hash recorded in docs/build-log/BP-24.md):
- Every screen shows "Sample data", and "Clear sample data" removes every sample row and leaves the real database untouched (F-S1-03).
- Sample mode: approve and send are refused for any sample item; the next backup, export, events, north-star counts and lessons contain no sample row (F-S1-03, GC-A1, GC-A6).
- Sign-up screen links the privacy policy, and every email footer carries `privacy_url` (F-S1-12).

Tier 2 (written with the code; no tag, no per-control e2e):
- ⌘K opens on Mac and Ctrl+K elsewhere in Chromium, Firefox and WebKit without the browser's own shortcut winning, and lists only allowed actions.
- Guided week has 7 tasks; hiding hides all; progress kept.
- For each Needs-you type the tip matches, has a valid dated source, does not repeat within 30 days; a `hidden` tip never shows; the off switch works.
- Highlights cover at least 60% of edit characters on the EVALS E8 fixture set (marked `test-fixture`). The real run needs Alicia's 50 edited drafts (about 60 minutes; Claude never writes labels): open a `needs-alicia` issue at the start, log the real number in docs/build-log/BP-24.md when she does it; it does not block this prompt (D574).
- Rejected drafts are never deleted and filter by reason; the health panel states who can see it; the diff shows when a similar approved draft exists.
Extend `tests/e2e/journey/founder-journey.spec.ts` with the sample and tip steps.
</acceptance_tests>

## Registry note
New control prefixes (SAMPLE, WEEK, CMDK, TIP, REJECTED, DIFF, HEALTH) fail closed to Tier 1. Add them to `tier2Patterns` in tests/contracts/registry.json with a D# from this prompt's block (D575–D579) and the reviewer's check; SAMPLE.open and SAMPLE.clear stay Tier 1 (they gate sample mode) with a registry row and @ctl e2e.

## Out of scope
Any change to approval or sending; the extreme cases in HARDENING_BACKLOG (clearing sample data mid real run, dead-source tips, ⌘K at 320 px, highlights on very short drafts).

<checks>
`python3 scripts/bugs_for.py BP-24` prints only this prompt's rows: Tier 1 rows get tests, Tier 2 rows are a review checklist. `pnpm verify:fast` while building, `pnpm verify:full` once before the PR, CI runs the 3-browser e2e. Tokens from tokens.css only; run the UI_COPY checklist; axe 0 violations; keyboard path; 320 px reflow. Record the log entry, D# and issue links in docs/build-log/BP-24.md. Resolve failures yourself (docs/STANDARDS.md §6) and record a D#.
</checks>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 approaches, then a fallback that still meets the requirement) and record a D# from your block. Never weaken a safety rule (GUARDRAILS_CODE) or remove a check. If a test or rail is wrong against the specs, fix it with evidence and record why (D140).
</on_failure>
