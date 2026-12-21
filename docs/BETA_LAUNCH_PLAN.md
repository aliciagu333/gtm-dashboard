# Beta launch plan
> Purpose: how the built product gets to real beta founders quickly and with no known serious bugs · Load: warm · Updated: 2026-12-21 · Decision: D259

## 1. Where we start (checked 2026-12-21)
- All 43 build prompts are on `main` (053f93d) and CI is green.
- Production is live at https://gtm-dashboard-df4.pages.dev. Claude's built-in browser (the browser pane in Alicia's Claude desktop app) opens it and shows the sign-in page. The cloud can't reach that address, so the built-in browser is how Claude checks the live site.
- The design gap list is closed: all 19 items were fixed and checked on staging on 12-18 (`qa/design-audit/GAP_LIST_RECHECK.md` in project files), including the Safari engine and the teammate and agency views. What is left is one look on the live site, not new design work.
- Open bugs: no `bug` issue is open. Two flaky Firefox tests are open (#149, #159). Neither is a Tier 1 safety test.
- Google sign-in is in Google's test phase. Only people Alicia adds by hand as test users can sign in (at most 100), and they see Google's "unverified app" screen until Google approves the app (docs/GOOGLE_VERIFICATION.md).

## 2. What "zero bugs" means here
No software has zero bugs, so the bar is measurable:
- **Before any invite:** 0 open S1 and 0 open S2 bugs (severity table in docs/TESTING_TIERS.md), and every check in §4 green on the commit that production is running.
- **During the beta:** every bug a founder hits is fixed with a test that fails without the fix, so the same bug can't come back.
- **An S1 during the beta** (a wrong or unapproved send, data loss, a security hole) pauses new invites until it is fixed.

## 3. Order of work
Each step starts only when the one before is done. Claude does every step except those marked **Alicia**.

| # | Step | Who | Done when |
|---|---|---|---|
| 1 | Live check of production with sample data ("Try with sample data"): every screen in §4.3 at desktop and phone width, in the built-in browser. Bugs filed as issues labelled `bug` + S1/S2/S3. | Claude | report in `qa/beta/live-check-1.md` (project files) |
| 2 | Fix every S1 and S2 from step 1. One fixer at a time, one bug per PR, each with its regression test. S3s are listed, not blocking. | Claude | 0 open S1/S2 |
| 3 | Fix or quarantine-with-issue the two flaky Firefox tests (#149, #159), so a red CI run always means a real bug. | Claude | 10 green main runs in a row |
| 4 | Sign in on production with her own Google account once, connect Gmail, and send one test email to her own test address (her steps 1 to 3 in §5). Claude watches the live site in the built-in browser while she does it. | **Alicia** + Claude | one real sign-in, one test email received, one reply seen in the app |
| 5 | Founder feedback route (§6, option A): the Send feedback button, plus a daily triage task that turns each note into an issue. The feedback address is a setting, never written in this public repository. | Claude | a test feedback note becomes an issue |
| 6 | Invite the first 3 founders: add them as Google test users, send them the beta founder kit. | **Alicia** | 3 founders signed in |
| 7 | First week: live check after every merge, feedback triaged daily, bugs fixed by severity. Then widen to more founders in groups of 5 to 10. | Claude | 0 open S1/S2 at each widening |

## 4. Quality gates (every change, before and during the beta)
1. **Main CI green:** all 4 required checks on the PR and again on `main` after merge. Never merge red. A red `main` stops all other merges until it is fixed.
2. **Safety tests:** every rule in docs/spec/GUARDRAILS_CODE.md keeps its test; no safety test is skipped, quarantined or weakened (sending approval, opt-outs, the 30-emails-a-day cap, the AI key store, backups, roles).
3. **Live check after each deploy**, two parts:
   - the founder journey on staging in all 3 browsers (Chromium, Firefox, WebKit) with test fakes: sign in → setup → research → drafts → approval (`tests/e2e/journey/`);
   - production in the built-in browser with sample data: sign-in page, Today, review deck, account page, Accounts, Replies, Meetings, LinkedIn, Settings, Your data, Privacy, Terms. For each: it loads, nothing is cut off at phone width, no error message, no browser console error, and it matches docs/design/style-preview-v11.html.
4. **Bug bar before invites:** §2. A bug is S1 or S2 if it matches the table in docs/TESTING_TIERS.md; when unsure, the higher one.
5. **Small PRs:** one bug or one feature per PR, so a failure points to one change.

## 5. Alicia's checklist (live version: issue #209)
Plain-language version of the open `needs-alicia` issues, in the order that matters for the beta.

**Needed before the first invite**
1. Sign in to the live site once with your Google account: https://gtm-dashboard-df4.pages.dev → Continue with Google (2 min). If Google says the address isn't allowed, do #145 first (add that address to the production sign-in client in Google Cloud, 2 min).
2. Connect your Gmail in Settings → Sending and send one test email to your test address, then reply to it (15 min, #15).
3. Check the beta founder kit (your Claude doc "GTM Dashboard — Beta founder kit") says the live address above, not the test site (5 min).
4. Choose the beta feedback address and save it as the repository variable `FEEDBACK_EMAIL`; it is visible in the site's code, so use a separate beta address. Add a Gmail filter that labels "Problem report:" emails `gtm-beta-feedback` (5 min; D261).
5. For each founder you invite: add their Google address as a test user in Google Cloud → OAuth consent screen → Test users (1 min each; at most 100).

**Soon, not blocking the first invites**
6. Submit the app for Google's review so founders stop seeing the "unverified app" screen (#109, free, ~30 min). Google can take weeks. If Google asks for a paid security check, stop and say so; we stay in the 100-person test phase.
7. Run the first-value speed check once with your own Claude key (#136, ~10 min, at most $15 on your key).

**Optional, any time (each makes a quality check stricter, nothing waits on it)**
8. Label 90 sample emails for the voice check (#102, ~30 min).
9. Label examples for the 4 quality checkers (#115, ~90 min).
10. Edit 50 sample drafts for the highlight check (#113, ~60 min).
11. Try team sharing with three of your Google accounts (#122, ~20 min).
12. Register a free Microsoft app so founders on Outlook can connect (#141, ~10 min). Until then the beta is Gmail-only.

## 6. Founder feedback route (Alicia chose A, 12-21)
The product is a static website with no server (R37, D118), so feedback can't post itself anywhere. Two $0 options:
- **A. Email to Alicia (chosen).** A "Send feedback" button opens the founder's own email app with a short message to Alicia's feedback address already filled in (what they were doing, the screen, the app version; no prospect data). The founder presses Send. Once a day Claude reads that label in Alicia's Gmail and turns each note into a GitHub issue with a severity. Founders need nothing new.
- **B. GitHub issue form.** The button opens a pre-filled GitHub "new issue" page. No triage step, but every founder needs a GitHub account and the feedback is public (the repo is public).

Either way, product code never sends the message: the founder does, from their own mail app (CLAUDE.md "drafts only").

## 7. Keeping it quick
- One live checker and one fixer at a time; no new process or CI changes unless `main` is red (D202 freeze stays).
- Claude posts only when something changes: a step done, a bug found, or something Alicia must do.
- Each fix reuses the existing tests and adds only its regression test.
