# Round 0 expert review: archetypes E (enterprise / regulated, Series A+) and F (agency)

## Summary
1. The v11 Today screen works for a seed founder working alone. It fails E and F because it ignores who is signed in, which workspace they are in, and the account depth Series A+ needs.
2. F is blocked:
   - There is no workspace switcher.
   - An Admin sees the same Approve buttons as an Owner.
   - The client Owner's approval screen exists only in the older docs.
3. E is slowed and misled. The card shows one person where Series A+ needs 3–5 contacts over 21–28 days, and slip alarms show days only, with no named reason.
4. The Series A+ features (tiers, buying-group map, exit criteria, security packet, mutual action plan) live almost entirely in the docs.
5. There is no feedback after actions. Approve and Skip just slide, Skip asks no reason, and "Approve 4" has no handler.

## Predicted task success
| Task | E | F |
|---|---|---|
| T1 | Hint | Fail |
| T2 | Hint | Hint |
| T3 | Hint | Fail |
| T4 | Hint | Hint |
| T5 | Hint | Fail |

## Issues
| ID | Sev | Arch | Task | Location | Problem | Fix |
|---|---|---|---|---|---|---|
| R0-EF-01 | Critical | F | T3 | Decision panel, Approve all | Buttons don't change by role; Admin sees Approve | Admin: "Mark ready for {client founder}"; Approve greyed with "Needs Owner"; header "Waiting on Dana: 5" |
| R0-EF-02 | Critical | F | All | Rail and header | No workspace switcher, client name or role badge | Switcher top-left with client name, an "Admin" badge and a shortcut; client name in the page title; "Written in Dana's voice" on the card |
| R0-EF-03 | Critical | F | T3 | DESIGN_V2 | The Owner's approval view and the agency's waiting view are undefined | Owner home = Today filtered to Owner actions; digest links to review (never sends from email); agency sees "5 waiting 2 days · Nudge" |
| R0-EF-04 | Critical | F | T1 | Today blocked states | Nothing designed for Owner pending, sign-off missing or mailbox not connected | Blocked-state checklist on Today |
| R0-EF-05 | Major | E | T3 | Person row, bulk summary | One contact shown; Series A+ needs 3–5; "People 5" is wrong | "4 people · 2 functions" with stacked avatars; expand for each person's role, start day and source; Remove/Swap |
| R0-EF-06 | Major | E | T3 | Bulk "Start Today" | Overstates speed under the cap | "First emails today; last account starts Thu" |
| R0-EF-07 | Major | E | T2,T4 | Accounts, Meetings | No tier, buying-group map, security packet, MAP or exit criteria on screen | Tier chip; Buying group section (non-LinkedIn sources); Series A+ kit order |
| R0-EF-08 | Major | E | T4 | Pipeline "Stalled 31" | No named reason or close-date slip | "Stalled: no dated next step for 31 days" / "Close date moved twice"; thresholds from the sales cycle |
| R0-EF-09 | Major | Both | T3 | Approve, Skip, Approve 4 | No confirmation, undo or reason | Toast with Undo; count "2 of 5 · 1 approved"; Skip reason chips |
| R0-EF-10 | Major | Both | T3 | Needs-you strip | LinkedIn card, agent questions, status strip and since-you-left missing | 4th card, status strip, agent-question cards |
| R0-EF-11 | Major | Both | T3 | Sample data, tip | Inconsistent sample data; tip names a prospect | Consistent data; tip names the person who actually replied |
| R0-EF-12 | Major | F | T5 | F-S8-10, F-S8-16 | Must switch workspace 10 times | Cross-client counts-only list + per-client weekly emails as Must for beta |
| R0-EF-13 | Major | E | T2 | Criteria drawer | Compliance unknown can be bulk-approved | For regulated workspaces, hold back accounts with unknown compliance |
| R0-EF-14 | Minor | Both | All | Stage label | Not clickable | Header chip linking to Basics → Stage |
| R0-EF-15 | Minor | Both | T2 | "8/10" | Reads like a score | "Meets 8 of 10 verified criteria" |
| R0-EF-16 | Minor | Both | T3 | Approve ⓘ | Omits LinkedIn, reply approval and stop-on-reply | Rewrite the copy |
| R0-EF-17 | Minor | E | T4 | "Meetings today" | Spec says next 24 hours | Label "Next 24 hours" |
| R0-EF-18 | Minor | Both | T3 | Deck aria-live; no keys | Whole card re-announced; no shortcuts | Short announcement; remappable A/E/S keys |

## Doc contradictions
1. The approval unit (FEATURES, PERMISSIONS, DESIGN_RULES r33 vs D84/D97).
2. Agency approval (DESIGN_RULES r45, PERSONAS, F-S5-09 vs D81).
3. Screens (F-S1-11, IA, SCR-15/16, TEST_PLAN, FL-09 vs DESIGN_V2).
4. Stage modes (two in IA/FLOWS SCR-03 vs three in D86).
5. Contacts per account (F-S2-05 says 1–3 vs 3–5 at Series A+).
6. DESIGN_V2 vs v11 (cards, Pipeline placement, stage chip, agent questions, status strip).
7. Lost homes (stakeholder page, security/procurement stages, F-S6-05).
8. PERMISSIONS "hide reply categories" must be report-only.

## Needs real users
Rubber-stamping across several contacts; client founder approval speed; whether agencies accept Admin; whether enterprise buyers find 3–5 contacts spammy; "N of 10" comprehension; whether the security packet is enough; time on task and SUS; mixed-up client voices.
