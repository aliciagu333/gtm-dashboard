# Round 0 expert review: archetypes A (pre-seed technical) and B (seed with traction)

## Summary
1. The v11 approval card is strong for B. Why them, Why now and Why you, each with a source, plus the criteria drawer make "why this account" readable in under 10 seconds.
2. Today in v11 diverges from DESIGN_V2. It has no LinkedIn-to-send queue, no Agent asks, no job strip, no Monday plan card and no "since you left" line, and it adds a Pipeline section that D84 moved into Meetings.
3. Three task surfaces have no design: reply approval, the weekly email (T5), and the setup and step-0 screens (T1). T3 and T5 cannot be completed as specified.
4. Pre-seed support is thin. Today has no visible home for hypotheses, required criteria, the commitment ladder or the design-partner tracker, and the "Why you" proof row conflicts with the pre-seed rule "no proof claimed".
5. The older docs (IA, FLOWS, PERMISSIONS, TEST_PLAN, FEATURE_MAP) still describe the 6-screen, 2-mode, approve-each-item model.

## Predicted task success
| Task | A (pre-seed) | B (seed) |
|---|---|---|
| T1 | Hint | Hint |
| T2 | Hint | Unaided on the card; hint in the Accounts list |
| T3 | Hint/fail | Hint |
| T4 | Hint (misses the commitment ask) | Unaided |
| T5 | Fail | Fail |

## Issues
| ID | Sev | Arch | Task | Location | Problem | Fix |
|---|---|---|---|---|---|---|
| R0-AB-01 | Critical | A,B | T3 | v11 Today; DESIGN_V2 §3 | No "LinkedIn to send" glance card or list | Add a 4th strip cell "LinkedIn · 3 · you press Send" with a Paste/Copy-and-open list |
| R0-AB-02 | Critical | A,B | T3 | v11 Replies "Reply →" | Reply review screen undefined | Reply card on the approval pattern: Decision, their message, drafted answer, Approve reply, no bulk |
| R0-AB-03 | Critical | A,B | T5 | DESIGN_V2 §2/§6; TEST_PLAN T5 | Weekly email and Keep/Undo have no mock; the in-app Lessons view is undefined | Mock the email (did last week's change work, 3 lessons with n, Keep/Undo); "Last week" link on the goal widget |
| R0-AB-04 | Major | A,B | T3 | v11 Show sequence | Shows only subject lines, so the founder approves bodies unread | Drawer shows full bodies with Edit; Approve stays one click |
| R0-AB-05 | Major | A,B | T3 | v11 Approve/Skip | No confirmation or undo; Skip asks no reason | Toast "Queued: first email Tue 9:14 to Jane Doe · Undo"; Skip shows one-tap reasons |
| R0-AB-06 | Major | A,B | T3 | v11 sample data | The same companies appear in the queue and in Pipeline | Use separate companies; show disqualifiers as gates |
| R0-AB-07 | Major | A,B | T3 | v11 tip | "Answer Jane first" points at an uncontacted account | Tie the tip to the real top reply, or drop the name |
| R0-AB-08 | Major | A | T2,T3 | Approve ⓘ; D98 | 7+ of 10 ignores pre-seed required criteria 1, 4 and 6 | Required criteria are gates; bulk only when all are met |
| R0-AB-09 | Major | A | T3 | Why you row | Pre-seed rule "no proof claimed" | At pre-seed the row is "What you'd build together" |
| R0-AB-10 | Major | A | T2,T5 | Accounts tabs | No Keep/Reframe/Kill and no hypothesis on the card | Hypothesis line on the card; Keep/Reframe/Kill on the tab past the floor |
| R0-AB-11 | Major | A | T4 | Meetings | No home for the commitment ladder or design-partner tracker | "Design partners" filter; outcome card records the rung |
| R0-AB-12 | Major | A | all | Goal widget | The pre-seed first metric is commitment rate | Stage-driven goal |
| R0-AB-13 | Major | B | T2,T3 | Why you chip | Proof permission level is invisible; no proof library screen | Permission shown on the chip; proof library location |
| R0-AB-14 | Major | B | T3 | Person row | The seed playbook has 2 contacts; the card shows 1 | A row per contact, with a stagger note |
| R0-AB-15 | Major | A,B | T1 | Setup | No time-budget step; step-0 screens missing | Add the time step and mock the step-0 screens |
| R0-AB-16 | Major | B | T2 | Accounts list | No "Meets N" and no sort | Add N and sort by it by default |
| R0-AB-17 | Major | A,B | T3 | v11 Today | Agent asks, job strip, Monday plan, empty state, since-you-left and warnings missing | Add them before calling v11 final |
| R0-AB-18 | Minor | A,B | T2 | "8/10" | Reads as a grade | Text "Meets 8 of 10" |
| R0-AB-19 | Minor | A,B | T2 | Criteria drawer | No "not met" state | Add not met, with its source |
| R0-AB-20 | Minor | A,B | — | Two blue buttons | Against style rule 2 | Replies cell uses a ghost button |
| R0-AB-21 | Minor | A,B | — | Stage chip | Not clickable | Make it a button to Basics → Stage |
| R0-AB-22 | Minor | A,B | — | Replies "2 / 1 needs" | The second reply is unexplained | "2 replies · 1 needs you · 1 opt-out handled" |
| R0-AB-23 | Minor | A,B | — | <860px | The rail is hidden with no replacement | Bottom tab bar |
| R0-AB-24 | Minor | A,B | — | aria-live | The whole card is re-announced | Announce the name and position only |

## Stage fit
- **Pre-seed:** defaults to seed logic in issues 08–12; no slot for disconfirming evidence. Add a "What argues against" row.
- **Seed:** lookalikes are well expressed; the proof library and multi-contact sequences are missing.

## Doc contradictions
IA (6 nav, Replies screen, 2 modes); FLOWS FL-01 (2-stage check, first value before step 0), FL-03 (item-by-item approval with a 60-second hold), FL-08 (in-app Lessons); PERMISSIONS (approve item by item); TEST_PLAN ("screens 1–5"); FEATURE_MAP (draft, missing new IDs); UI_COPY patterns vs v11 (labels, fit text, "Stalled" not in the status words, "·" chains, rule numbering); weekly email and Monday plan not linked.

## Cannot judge without real users
Whether founders read the evidence before approving; rubber-stamping in bulk; trust in "Meets N of 10"; whether A writes usable hypotheses; whether 10–20 minutes a day is realistic; the value of the tip; LinkedIn paste comfort; weekly email use; deck reading time.
