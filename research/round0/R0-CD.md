# Round 0 expert review: archetypes C (GTM operator) and D (non-technical solo founder)

## Summary
1. v11 is calm, scannable and honest about evidence. It has no operator view, and neither v11 nor DESIGN_V2 shows how C hands work to the founder, so C fails T1 and T3.
2. D's setup path breaks the "no Google Cloud steps" promise: personal-Gmail testing mode, the forwarding filter, DNS. Only the manual fallback works for D, and then reply opt-outs depend on D pasting replies in.
3. v11 is missing four Today sections DESIGN_V2 requires (LinkedIn to send, agent asks, status strip, setup blockers) and adds a Pipeline table that D84 moved to Meetings.
4. Approving never shows the email bodies; there is no feedback after Approve and no Undo.
5. The sample data contradicts itself (the same companies are in the deck and in Pipeline).

## Predicted task success
| Task | C | D |
|---|---|---|
| T1 | Fail | Fail full path; Hint with the manual path first |
| T2 | Unaided | Hint |
| T3 | Fail as proposer; Owner side Unaided | Hint |
| T4 | Unaided | Hint |
| T5 | Hint | Fail in-app; Hint with an email mock |

## Issues
| ID | Sev | Arch | Task | Location | Problem | Fix |
|---|---|---|---|---|---|---|
| R0-CD-01 | Critical | C | T1 | FL-01; Setup | The person who signs up becomes Owner | First question "Who approves sends? Me / My founder"; "My founder" creates a pending Owner invite (D81 pattern); F-S1-02 becomes Must |
| R0-CD-02 | Critical | C | T1 | Setup → inbox | Only the Owner connects the mailbox | Admin step "Send [founder] a 1-click connect link", with Waiting/Connected status |
| R0-CD-03 | Critical | C | T3 | Deck actions | No "Ready for founder", no "Proposed by", no waiting state | Admin primary button "Send to founder"; Approve greyed; "Waiting for [name]: 5, oldest 2 days"; Owner card shows "Prepared by [C]" |
| R0-CD-04 | Critical | D | T1 | PERSONAS inbox; FL-02 | Personal Gmail testing mode needs Google Cloud, shows warnings, and expires every 7 days | D starts on the manual fallback; connected inbox only via the hosted verified app; testing mode hidden from D |
| R0-CD-05 | Critical | D | T1/T3 | FL-02 fallback; P13 | Without reply capture, opt-outs by reply aren't automatic | Hosted unsubscribe link suppresses instantly; the daily check asks "Did anyone ask you to stop?" first and blocks the next step until answered; say so at setup |
| R0-CD-06 | Major | D | T1 | FL-02 step 3 | Forwarding filter is 6+ Gmail clicks | Screenshot walkthrough with a "Check now" button; BCC or a "Replied" button until it works |
| R0-CD-07 | Major | D | T1 | F-S4-07 | DNS fixes need registrar access | Plain status, registrar-specific steps, "Send these steps to whoever set up your website" |
| R0-CD-08 | Major | D | T1 | Stage picker | Funding stages don't fit bootstrapped businesses | Ask about traction and map it to a stage |
| R0-CD-09 | Major | All | T3 | Show sequence | Bodies never shown | Rows expand to full body plus the To line; Edit in place |
| R0-CD-10 | Major | All | T3 | Approve/Skip/Up next | No confirmation or Undo; Up next skips the decision; no Skip reason; no Regenerate; no end state | Toast with Undo; "Later" action; reason chips; Regenerate; "All 5 reviewed" |
| R0-CD-11 | Major | All | T3 | Today | Missing sections | Add them in DESIGN_V2 order; blockers above Needs you |
| R0-CD-12 | Major | All | T3/T4 | Sample data | Same companies in the deck and Pipeline | Different companies |
| R0-CD-13 | Major | D | T2/T3 | Fit chip | "8/10" reads as a rating; mixed wording; D never wrote the criteria | "Meets 8 of 10 criteria"; ⓘ "Set from your setup answers. Edit in Rules." |
| R0-CD-14 | Major | All | T2 | Criterion 8 | Warm path is hard to verify without LinkedIn data | Only from founder-given data (contacts, email history); otherwise Unknown |
| R0-CD-15 | Major | C/D | T3 | Tip | Names the wrong person; "within an hour" is impossible when C needs founder approval | Name the person who replied; for C workspaces, nudge the Owner |
| R0-CD-16 | Major | All | T3 | <860px | No navigation on mobile | Bottom tab bar |
| R0-CD-17 | Major | D | T5 | Lessons | Buried in Accounts; "L" jargon | "Last week" entry on Today (Fri–Mon); "Our estimate" instead of L |
| R0-CD-18 | Major | D | All | Jargon | sequence, cap, trigger, hypothesis, pipeline, etc. | Plain-language mode on by default for D |
| R0-CD-19 | Minor | All | T3 | Replies "2 / 1" | The numbers disagree | One number; ⓘ explains the rest |
| R0-CD-20 | Minor | All | T3 | Rail counts | Counts categories; duplicate badge | Count items or use a dot; drop the Accounts badge |
| R0-CD-21 | Minor | All | T3 | Approve status clock | "Waiting" is wrong; not a fixed status word | "Needs you" with the amber icon |
| R0-CD-22 | Minor | D | T4 | Meetings today | Tomorrow's meeting is hidden | "Next 24 h" |
| R0-CD-23 | Minor | All | T3 | Approve all | Invites approval before review | Summary lists the 5 company names; show the button after 1 card has been viewed |
| R0-CD-24 | Minor | D | T3 | Why you | No proof yet | "No proof yet: add a customer story" row, non-blocking |

## Doc contradictions
PERMISSIONS (approve item by item; no bulk row); FL-03 (per-draft with a 60-second hold; Today order differs); IA navigation (Replies, Pipeline, Lessons); FL-01 (2 modes; "user is Owner"); UI_COPY rules 3/7 vs D95/D97/v11 vs D86 wording; internal codes in DESIGN_V2 (H6, "L tags"); TEST_PLAN ("screens 1–5", SUS ≥80 vs ≥68 floor; T5 has no screen); "setup without Settings" vs SCR-26/27 under Settings; PERSONAS testing mode; P4/P13 "stop within 48h" vs immediate; D85 vs D98 wording; D88 Inter superseded by D94 Geist.

## Needs real users
Whether founders read the evidence before approving (and with bulk); time to approve and daily load; founder approval speed for C; real difficulty of D's setup; trust in the agent's voice; reception of the tip; whether the fit count reads as a score; 5-second and first-click tests, SUS, screen-reader use.
