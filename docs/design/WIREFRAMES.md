# Wireframes (P4b step 4)
> Purpose: low-detail layout of every screen in IA.md, with where each lives on the canvas · Load: warm · Updated: 2026-12-01 · Format: D78 step 4; canvas https://claude.ai/artifact/HUctnqkzWpzZKi6pGcukFp ; sources mirrored in docs/design/wireframes/
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


## How to read
Grey boxes = content areas; one blue button = the main action; small blue text = notes (F-IDs, rules). Sample text only (brackets), no real companies. (S) = Should, built during the beta (R34). Fixed rules (D79–D81) shown on the Overview board.

## Board → screens
| Board (artboard file) | Screens | Flows |
|---|---|---|
| Main — Overview + index | rules strip, app shell, home by role, index | all |
| Onboarding | SCR-01 Sign-up · 02 Describe product · 03 Stage + sales cycle · 04 First value | FL-01 |
| Today | SCR-05 Today · 06 Draft review · 07 Send hold | FL-03, FL-04 |
| SendHelpers | SCR-08 LinkedIn helper · 09 Manual send + daily reply check · Today empty/blocked states | FL-02, FL-03, FL-15 |
| Replies | SCR-10 Replies by intent (+ capture states) | FL-05 |
| Accounts | SCR-11 Segments · 12 Account list · 13 Account page · 14 Person panel | FL-12, FL-16 |
| Pipeline | SCR-15 Board (both modes) · 16 Deal page · slip flags + move menu | FL-07 |
| Meetings | SCR-17 Meetings · 18 Meeting kit · 19 After the call | FL-06 |
| Lessons | SCR-20 Digest · 21 Variant (S) · 22 Proposals (S) · 23 Rejected (S) · 24 Review health | FL-08 |
| SettingsA | SCR-25 Workspace · 26 Setup tracker · 27 Sending · 28 Voice · 29 Do-not-contact | FL-02, FL-11, FL-15 |
| SettingsB | SCR-30 Members · 31 Notifications · 32 Cost · 33 Data & privacy · 34 Audit log · greyed-control pattern | FL-13, FL-14 |
| Roles | SCR-35 Switcher · 36 Light Owner home · 37 Viewer home · 37b Cross-client (S) · 41 Sign-off page · agency invariants | FL-09, FL-10 |
| System | SCR-38 Activity log · 39 Digest · 40 Public page (S) · 12 banner/error patterns | FL-15 |

Coverage: all 42 IA screen IDs appear on the canvas (script check 2026-12-01).

## Layout decisions made while wireframing (L, to be reviewed in step 7)
1. Today shows its five sections side by side as an overview, then reviews one item at a time in the Draft review panel (SCR-06).
2. Send hold (SCR-07) is a small confirmation with the scheduled slot and "cannot be recalled" line; cancel also lives in the activity log, so it is not timer-only (WCAG 2.2.1).
3. Replies use three columns: intent splits · reply list · reply + suggested answer.
4. The meeting kit opens with the "say this" box, then an 8-tile grid; the kit stacks to one column at 320 px.
5. After the call is a single prefilled card with one Confirm button.
6. Settings is one page per section; blockers in the Setup tracker each carry their own fix action.
7. The light Owner home (agency-managed) shows only approvals, replies, meetings and the weekly report, with "Open full app".

> Update 2026-12-01 (D89): the rough boards still show shorthand text and inline explanations. The launch design pass rebuilds them to docs/design/UI_COPY.md v2: three text layers, short Decision and Evidence sections, and Show details. docs/design/style-preview.html is the current reference for both.
