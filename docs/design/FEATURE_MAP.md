# Feature map — where every feature lives (D84)
> Purpose: show that the 3-screen design keeps all 131 features, and where each one goes · Load: warm · Updated: 2026-12-01 (draft; finalised after AG-17/AG-18) · Format: home → F-IDs; (S) Should, (L) Later
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


## The product in one line
Research agents find the right accounts and the facts behind them → the dashboard writes each account's email + LinkedIn sequence → you approve each account once → it sends, follows up and stops on its own → replies and meetings come to you → it learns every week.

## Where things live
| Home | What the user sees | Count |
|---|---|---|
| **Today** | Only what needs you right now: accounts to approve, replies to answer, LinkedIn messages to paste, warnings that need action. Empty = done | 24 |
| **Accounts** | The research list grouped by ICP hypothesis; click an account for why, facts, people, sequence status | 19 |
| **Meetings** | Calendar of company cards; click for "what to say"; one-tap outcome after; deal stage as a tag | 13 |
| **Settings gear** | One-time setup and preferences | 25 |
| **Weekly email** | What worked, what changed, Keep/Undo | 8 |
| **Back end (no screen)** | Agents, checks, timing, stop rules, guardrails, learning — shown only through "why" links and warnings | 30 |
| **Everywhere** | Accessibility, plain language, undo, empty states | 12 |
(Some features appear in two homes; counts use their main home.)

## Today — "what needs you"
F-S3-06 queue (now: accounts to approve + replies + LinkedIn pastes + warnings) · F-S3-07 verdict buttons · F-S3-08 progress · F-S3-09 edit / why this wording · F-S3-10 queue size · F-S3-11 propose for approval · F-S3-13a review-habit nudge · F-S3-15 "check this one" · F-S3-03 unverified facts · F-S3-04 low-evidence label · F-S4-03 send confirmation · F-S4-12 / F-S4-18 LinkedIn copy or assisted paste · F-S4-11 health warnings · F-S5-01 reply triage · F-S5-02 suggested replies · F-S5-03 reply alerts · F-S8-15a away pause · F-S3-05 (S) · F-S3-12 (S) · F-S3-16 (S) · F-S3-13b (S) · F-S5-07 no-show (S) · F-S5-08 referral (S) · F-S8-16 agency cross-client (S)

## Accounts — "who and why"
F-S2-01 ICP hypotheses (as tabs, with counts) · F-S2-02 list · F-S2-03 ranking in words · F-S2-04 account page + lineage · F-S2-05 people · F-S2-06 evidence cards · F-S2-07 evidence strength · F-S4-13 sequence status per account · F-S4-16 bounced person · F-S4-09 region per person · F-S8-07a owner · F-S1-06 first value (first 3 accounts) · F-S2-10 snooze (S) · F-S2-14 founder input (S) · F-S2-15 follow (S) · F-S4-17 bulk region (S) · F-S5-05 not-now (S) · F-S5-11 re-engage (S) · F-S8-08 saved views (S)

## Meetings — "what's booked and what to say"
F-S5-10 booking capture · F-S6-01 meeting kit ("say this" first) · F-S6-03 prep timing · F-S6-04 discovery kit · F-S6-06 one-tap outcome · F-S6-07 stage (now a tag + filter, not a board) · F-S6-08 stalling flag · F-S7-09 north-star line · F-S6-05 enterprise packs (S) · F-S6-11 stage artifacts (S) · F-S6-12 ask the kit (S) · F-S8-12 coaching (S) · F-S6-13 rehearsal (L)

## Settings gear — set once, change any time
Setup: F-S1-04 product · F-S1-05 stage · F-S1-13 sales cycle · F-S1-10 time budget · F-S3-01 voice · F-S4-01 inbox · F-S4-02 send path · F-S4-07 domain check · F-S4-08 setup checklist · F-S5-12 reply capture · F-S5-04 booking link
Controls: F-S4-04 daily cap · F-S4-10 pause · F-S4-06 do-not-contact · F-S9-02 cost · F-S9-04 notifications · F-S8-01 team & roles · F-S8-02 workspace switcher · F-S8-04 agency client workspace · F-S8-13 sign-off link · F-S8-05 viewer setting · F-S8-06 audit log · F-S9-05 data rights · F-S4-14 other channels (S) · F-S8-14 sharing (S) · F-S9-08 retention (S) · F-S9-09 plain-language mode (S) · F-S1-02 role pick (S) · F-S8-07b hand-off (S) · F-S8-15b recovery (S) · F-S8-10 client report (S) · F-S5-09 hidden categories (S) · F-S8-09 compliance step (L) · F-S8-11 SSO (L) · F-S9-07 billing (L) · F-S2-12 own data APIs (L)

## Weekly email — "what worked, what changed"
F-S7-02 lessons + Keep/Undo · F-S7-03 honest small numbers · F-S7-05 lesson thresholds · F-S7-09 north star · F-S7-04 comparisons (S) · F-S7-06 improvement proposals (S) · F-S7-07 "what changed" badge (S) · F-S7-08 variant detail (S)

## Back end — runs on its own; visible only through "why" links, the activity log and warnings
Research and quality: F-S2-09 email verification · F-S2-11 public signals · F-S2-13 duplicates · F-S3-02 draft rules · F-S3-14 reviewer agent · F-S9-03 evidence gate · F-S7-10 validated judges · F-X-09 quarantine of untrusted text · F-X-10 eval + red-team in CI · F-X-07 run tracing
Sending and safety: F-S4-04 cap enforcement · F-S4-05 opt-outs + 48h confirm · F-S4-06 suppression checks · F-S4-09 region gates · F-S4-11 health guard · F-S4-13 sequence timing + stop rules · F-S4-15 spaced scheduling + re-checks · F-S4-16 hard bounces · F-S5-06 out-of-office (S)
Learning: F-S7-01 event log · F-S2-03 ranking updates · F-S7-05 thresholds · F-S3-13a habit tracking
Platform: F-S1-01 sign-in · F-S8-03 workspace isolation · F-S9-01 self-host (S) · F-S9-06 Phase B (L) · F-S6-10 recording (L)

## Everywhere
F-S1-07 "what the agent does / never does" · F-S1-08 data-use notice · F-S1-11 app shell (3 items + gear) · F-X-01 WCAG 2.2 AA · F-X-02 charts as tables · F-X-03 plain language · F-X-04 undo + activity log · F-X-05 empty states · F-X-11 phone width · F-S1-03 sample data (S) · F-S1-09 guided first week (S) · F-S1-12 public page (S)

## Features that change because of D84 (approve per account)
- F-S3-06 / F-S3-07: the queue item is an **account** (its full sequence), not a single email.
- F-S4-13: steps after approval send on schedule; any reply, bounce or opt-out stops them.
- F-S3-15: "check this one" applies to the account's sequence.
- F-S5-02: every reply to a person still needs approval.
- F-S1-11: menu becomes Today · Accounts · Meetings + gear.
(Applied to FEATURES.md when the redesign is approved.)
