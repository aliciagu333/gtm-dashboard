# Hardening backlog
> Purpose: rare or extreme cases moved out of the build prompts in lean build mode (Alicia, 2026-12-07). Nothing here is deleted; it is prioritized after beta from real bugs. Each section is owned by the rewrite batch that created it. Tier 1 safeguards are never moved here. How to add (D200): a new section per rewrite batch, one bullet per cut item, `- <the case, one line> (was: where in the old prompt)`.

## BP-23 (notifications, data rights)
- A 2 GB export on a low-memory laptop (Firefox/WebKit chunked build, memory ceiling). Tier 1 (data).
- Erasure requested while a send for that person is scheduled (cancel the step, then erase). Tier 1.
- Erasure request for someone who also unsubscribed (suppression kept and stated is a Must test; the combined timing cases are here). Tier 1.
- Restore from a backup made before an erasure, on every engine and on a second device (basic replay is Must; matrix here). Tier 1.
- Workspace deletion while a second tab is open and a backup is mid-upload. Tier 1.

## BP-24 (onboarding, review extras)
- Clearing sample data while a real research run is going. Tier 2.
- A tip whose source went dead between releases (the `hidden` flag is Must; automated weekly check is here). Tier 2.
- ⌘K menu on a 320 px screen. Tier 2.
- Highlights on very short drafts (under about 20 words). Tier 2.
- Real E8 run: Alicia's 50 edited drafts (needs-alicia, does not block).

## BP-25 (research extras)
- Source registry outage mid-refresh at 50,000 rows (partial results kept is Must; retry matrix here). Tier 2.
- A 50,000-row CSV with formula cells at full scale on WebKit (cap, off-main-thread parse and neutralising are Must). Tier 1 for the neutralising.
- Two champions moving to the same company at once from different sources (one account, two moves is Must; race ordering here). Tier 2.
- Waitlist row already suppressed inside a bulk import with mixed kinds. Tier 1.

## BP-26 (sending, reply extras)
- Outlook tenant with admin-approval or conditional-access errors beyond the plain message and manual path. Tier 1.
- Delta link expiry combined with a partial Sent Items scan. Tier 1.
- Not-now reply followed a week later by a funding round (the signal-only rule is Must; interplay with the 30–45 day window and the 90-day rule is here). Tier 1.
- Referral to someone already suppressed, with the founder overriding. Tier 1.
- A no-show found at 3 am while the app was closed, several at once. Tier 2.
- Region change on a person with approved steps across many sequences at once. Tier 1.

## BP-27 (kits, pipeline extras)
- A question the sources cannot answer on a very sparse kit (the "can't answer" line is Must). Tier 2.
- A deal that skips kit stages entirely (pattern tracker input). Tier 2.
- A win/loss call skipped repeatedly, and a laptop closed well past day 30 across several deals. Tier 2.
- Enterprise pack for a seller with no history yet. Tier 2.
- Slip threshold edited to an invalid value through a stale tab. Tier 2.

## Tests-ahead branches affected (hashes in docs/build-log and project memory)
The tests-ahead branches written before lean mode (bp-23 3f87547, bp-24 a279c9f, bp-25 c8d7b26, bp-26 d26e19e, bp-27 fd664bc) keep every Tier 1 test. Builders drop these as Tier 2, writing them with the code or leaving them out:
- BP-24: all tests except sample-mode labelling/clear, refusal and data exclusion, and the footer/privacy link. E8 highlight test stays as a fixture-based Tier 2 test.
- BP-25: snooze/follow timing, buying-group, champion graph, universe-at-scale Accounts budget, cost-report and rate-limit pacing tests (the cost cap, the database approval guard, import suppression and export/erase coverage stay Tier 1).
- BP-26: other-channel checklists, proposed slots (DST), no-show, referral top-priority tests; the body-change approval void, delegate-not-created, Disconnect Outlook stay Tier 1. Outlook adapter, CSP/SEC-50, bulk region, not-now/re-engage gates, suppressed referral and delegate stay Tier 1.
- BP-27: kit sections, artifacts links, slip-editing, win/loss timing and stage-pattern tests (ask-the-kit cost cap and no-send-tool, lookalike suppression stay Tier 1).
- BP-23: all tests stay Tier 1.
## BP-10 first value (D439)
- A founder who switches stage right after first value: re-rank or re-check shown accounts and leave no stale reason on screen (D170).
- Slow sites, a services company, a very large site.

## BP-11 inbox, domain, legal, region (D449)
- Registrar-specific fix steps and "send these steps to whoever set up your website" tailoring.
- Separate-domain advice and the 14–28-day warm-up task.
- "Test not received in 5 minutes" guidance for the DKIM test mail.
- Sending-alias edge cases beyond the verified-alias check.

## BP-12a send gate (D459)
- A pause arriving between reservation and the Gmail call, and a backup going stale mid-session, beyond the tests 9-10 coverage.
- Nothing from EM-03/04/17/18: they are Tier 1 home rows and stay tested.

## BP-12b scheduler and pause (D469)
- Half-hour-offset time zones beyond the DST property test.
- A reply arriving one second before hand-off; an app update during a send session.
- Holiday calendars beyond Mon–Fri.

## BP-13 suppression and health (D471)
- BP-13: an opt-out arriving between reservation and hand-off (was: BP-13 scope "Be ambitious", covered by GC-B6/EM-39 re-tests elsewhere)
- BP-13: a bounce for a message sent from another device (was: BP-13 "Be ambitious")
- BP-13: an opt-out made after the latest backup, followed by a restore, combined with other failures (the plain case stays an acceptance test) (was: BP-13 "Be ambitious")
- BP-13: a wrong-person reply on a shared domain (was: BP-13 "Be ambitious")

## BP-13b data-safety drills (D481)
- BP-13b: combined-failure drills: Safari purge while a send session was open; corrupt newest backup plus an opt-out in between (was: BP-13b "Be ambitious")

## BP-14 LinkedIn helper (D491)
- BP-14: LinkedIn layout change breaking the extension's focused-box detection; extension installed but notice not accepted (covered by the "Paste for me" error cell); an opt-out arriving while the list is open on a second tab (was: BP-14 "Be ambitious"; the stale-tab Copy refusal stays an acceptance test)
- BP-14 build (D493, D498): canCopy's "Owner away" stop reads false until an away/no-review signal exists (no owner_away table in the migration plan yet); cross-tab freshness is LinkedIn-only (BroadcastChannel "gtm-linkedin"), other screens still show a stale copy of the database until reload. Multi-tab writes (D498): a tab reopens the database after another tab's write, but BP-01a's single leader worker is still missing in the browser, so two tabs writing at the same moment, or a query already running when the message arrives, can still put old data back; each reopen also leaves the dropped PGlite in memory until the tab reloads.

## BP-15 replies (D501)
- BP-15: a reply forwarded by a colleague; a one-word "stop" in other languages beyond the ≥8 non-English set; an auto-reply that quotes the email in an unusual encoding; two replies in a minute; a model outage mid-triage beyond the AI-70 re-test (was: BP-15 "Be ambitious")
- BP-15: growing the labelled reply set past 120 (e.g. Alicia's private anonymized set) (was: BP-15 context, optional)

## BP-13 to BP-15 tests-ahead note
- Tests-ahead branches now partly Tier 2 hardening (D197, D200): BP-14 `UI-14`, `bp-14-list.test.ts` and the layout parts of `tests/e2e/bp-14-linkedin.spec.ts`; BP-15 `UI-40` (its only Tier 2 row) and the card-layout parts of `tests/e2e/bp-15-replies.spec.ts`; BP-13 `UI-13`, `SEC-14`/`EM-59`/`JOB-40` re-tests stay (Tier 1). Keep them if already passing; do not extend them.
## BP-06 to BP-09 (batch lean/bp-06-09)

### BP-06 account page, people, evidence, email verification
- People who changed jobs since the source was written (AI-43 beyond the same-name and ex-employee fixtures). Tier 2.
- Shared inboxes (info@, sales@) beyond the "role address flagged" rule; companies with no team page; sources that disappear between re-checks (beyond "Source no longer available"). Tier 2.
- Proof items with "anonymized" permission in every Why-you phrasing variant. Tier 2.
- Tests-ahead Tier 2 hardening dropped from the first pass: bug tests AI-39, AI-41, AI-42, UI-32, WEB-33, WEB-34 and per-control e2e cases (the behaviour is still required; a reviewer checks it).

### BP-07 voice, writer, reviewer
- Thin or conflicting evidence cards across one account; a founder with an unusual voice; accented names and very long company names in subject and body; a stage switch mid-draft. Tier 2.
- Voice judge κ per test voice beyond plumbing on cassettes (live eval on Alicia's key stays a needs-alicia item, needed before BP-20). Tier 2.
- Reviewer rubber-stamp cases beyond E3 on cassettes (AI-50), IME composition, paste cleaning, form reset (UI-17, UI-40, UI-63), locale pages (WEB-22). Tier 2.

### BP-08 review queue
- Empty deck, one item, 30 items at 320 px, a card that disappears while open, slow network, two tabs with remapped keys. Tier 2 (the two-tab "Already reviewed" and key-repeat cases stay Tier 1 in the prompt).
- Invalid nesting and focus obscured by sticky bars (UI-34, UI-71); extra per-screen timing beyond the 200 ms card render. Tier 2 (UI-92 itself stays Tier 1 via BP-02).

### BP-09 owner approval
- Network failure mid-batch beyond the all-or-nothing-per-account test; an account that loses its trigger while the summary is open; an edit in another tab during approval beyond the GC-A2 test. These touch approvals, so they are Tier 1 the moment a real bug shows: promote with tests.
- Toast announcement timing for assistive tech (UI-44) and the stage-switch question UI states. Tier 2.

## BP-28 to BP-33 (lean/bp-28-33)
Tests-ahead tests for these prompts that cover only Tier 2 behaviour are Tier 2 hardening: keep them if already passing, do not finish unfinished ones.

### BP-28 learning extras
- Rollback during a canary beyond the single breach test; Owner answering on day 8; approval while the regression runner is over the cost cap; variant with no data on every screen.
### BP-29 extras, self-host, purge
- Saved view naming a filter that no longer exists; self-hoster without a custom domain edge cases; laptop closed for a month (purge catch-up); engaged person first collected 13 months ago (kept) beyond the acceptance test.
### BP-30 data APIs, recording, rehearsal
- 2-hour transcript over the cost cap; audio file when storage is full; transcript with extra attendees; rehearsal at thin history and at the 20-turn cap beyond the main test.
### BP-31 company sign-in, verification
- Alias-domain account joining a domain-restricted workspace; Workspace account with no `hd` beyond the main test; Google asking for changes after submission; planted extra store variants.
### BP-32 shared workspaces 1
- Member removed mid-session; role changed while a form is open; Owner away across a weekend; Viewer with redaction off; 50,000-op stress beyond spike gate (e).
### BP-33 agency workspaces
- 30 real client workspaces memory profile while switching; guest signing in with a different Google account beyond the ignored-decision test; guest rejecting after partial approval; agency member removed from one client only; disputed usage line edge cases.
## BP-16 booking capture (D511)
- BP-16: a booking reschedule that crosses a daylight-saving change (was: "Be ambitious" line, scope)
- BP-16: a booking made by a colleague of the prospect (was: "Be ambitious" line, scope)
- BP-16: a booking email that lands in Spam (was: "Be ambitious" line, scope)
- BP-16: booking tools other than Calendly and Cal.com (was: scope, "other tools allowed")

## BP-17 meeting kits (D521)
- BP-17: a meeting with five attendees; a prospect with no public news beyond the "partial" label (was: "Be ambitious" line)
- BP-17: design-partner terms editor (PARTNER.terms.edit) and needs extracted by the AI and the founder independently, then merged (was: scope, commitment ladder)

## BP-18 pipeline and proof (D531)
- BP-18: a deal moved backwards; a close date moved twice (was: "Be ambitious" line)

## BP-19 learning loop (D546)
- BP-19: the "Your numbers" panel after about 200 accounts or 10 opportunities (was: scope, stage decision rules)
- BP-19: one big-swing variable per test enforcement; intervals clustered by account; the ~750-per-arm "Directional" rule (was: scope, lesson thresholds F-S7-05/12)
- BP-19: a founder who never answers beyond the 7-day canary rule; one huge segment (was: "Be ambitious" line)

## BP-20 judges and evals (D554)
- BP-20: pairwise judge result with A and B swapped (AI-51); judges re-validated after a model update (AI-52); repeated-run tolerance bands (AI-54); same-ID drift by comparing hand-run weekly results (AI-13) (was: acceptance tests and bug_guards; the register rows are Tier 2)
- BP-20: a model ID retired overnight; a prompt change that helps one stage and hurts another; a judge that drifts after an update; a test set with only easy cases beyond the should / should-not rule (was: "Be ambitious" line)

## BP-16 to BP-20 tests-ahead note
- Tests-ahead branches tests-ahead/bp-16..bp-20: tests for the Tier 2 items above (BP-16 invitation suggestion and booking-link-in-draft, BP-17 kits/outcome/ladder, BP-18 pipeline, BP-19 stats/loop display and north star, BP-20 judge, set and gate checks other than red-team, cassette, budget) are Tier 2 and may be trimmed by the builder; passing ones stay. Tier 1 tests (JOB-20/23/24/25/26/29, EM-66, GC-C3, LG-1…LG-9, SEC-35, DB-63, AI-35, AI-55, AI-56, AI-58, R37 budget) stay unchanged.

## BP-14 review notes
- BP-14: a pasted "stop" from a LinkedIn-only person (no email) cancels that account's steps but adds no suppression row, so the person is not blocked on other accounts; suppress by person id once BP-11's suppression accepts a person target.
- BP-14: `http://localhost:4319` sits in the extension manifest's `externally_connectable` list for e2e; drop it from the published build.
