# Journey map (P4a D3)
> Purpose: every step of the user's journey → screen, job, persona variations, requirement, evidence · Load: warm · Updated: 2026-12-01 · Format: PRODUCT_DESIGN_PLAYBOOK D3
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


| # | Step | Screen | Job | Persona variations (PERSONAS.md) | R# | Evidence |
|---|---|---|---|---|---|---|
| 1 | Hear about it | Public page / GitHub README | Understand value in 10 s | – | R9 | AG-7 C27 |
| 2 | Sign up | Sign-up | Start without setup | role chosen: founder / operator / agency / team member / viewer | R1 | AG-7 C25 |
| 3 | Describe product | Paste site or 3 sentences | No forms | non-technical: plain prompts | R1 | AG-1 concl. 8 |
| 4 | Stage + mode | Stage confirm | Right mode | pre-PMF → discovery mode; traction → pipeline mode | R15, R28 | AG-1 concl. 1, 7 |
| 5 | **First value** | 3 ranked accounts + evidence + draft (<5 min) | Who and why | agency: per-client workspace | R2, R4 | DESIGN_BRIEF |
| 6 | Segments / ICP | Segment hypotheses board | Testable ICP | enterprise seller: buying-group view | R1, R28 | AG-1 concl. 8, AG-11 C3 |
| 7 | Connect inbox | Guided wizard (Workspace / Gmail / Outlook) or copy-paste fallback | Send safely | non-technical: fallback first | R9, R23 | AG-12 |
| 8 | Voice + tone | Voice profile + tone dials (recommended) | Sounds like me | per-person voices (team, agency) | R14 | AG-3 |
| 9 | GTM setup tracker | Checklist with blockers | Safe to send | region gates (EU/UK/CA) | R23, R24 | AG-7 concl. 13, AG-6 |
| 10 | **Daily queue** | One queue: approve drafts · replies · briefs · LinkedIn to send | Approve fast, with proof | time budget 5/20/60 min; approver routing | R2, R8 | AG-7 UX 1–13, AG-6 G2 |
| 11 | Send | Send + LinkedIn copy/open | Sent safely | caps, opt-out, kill switch | R11, R23 | AG-6, D66 |
| 12 | Replies | Sorted replies + suggested responses | Respond right | non-routine → founder | R3, R21 | AG-4 |
| 13 | Booking | Booking link + confirmation/reminders | Meeting held | – | R22 | AG-4 C6–C9 |
| 14 | Meeting kit | Brief per stage: talk track, questions, objections, proof, next step | Know what to say | enterprise: security pack, stakeholder map | R32 | AG-11 kit |
| 15 | After the call | Capture form + next step + slip alarm | Move the deal | long-cycle view | R21, R32 | AG-11 C8 |
| 16 | Pipeline | Stages through close + commitments | See the deal | viewer role read-only | R21 | AG-11 |
| 17 | Lessons | What worked + proposed changes (approve/reject) | Improve weekly | shared lessons on teams | R5, R6 | AG-5 |
| 18 | Scale | More segments, seats, paid data, BYOK + cost meter | Grow safely | agency billing per client | R10 | AG-7 concl. 8–12 |

Prototype (screens for steps 3–5, 10–14, 17 + role switcher for archetypes C, F, G, H): https://claude.ai/artifact/82N8VxMxSHGNWvKT19qGzx

## Coverage check
- Every journey step has a screen: yes (18/18).
- R# coverage: R1–R11, R14, R15, R21–R24, R28, R32 map to steps; R12, R13, R16–R20, R25–R27, R29–R31 are process/design requirements traced in TRACEABILITY.md.
- Every archetype A–H has its adaptation on at least one step.

## Risky steps — alternatives to test (D3)
- Step 7 inbox: (a) wizard first vs (b) copy-paste first, connect later → test with D (non-technical). Lean: (b) (time to first value).
- Step 10 queue: (a) one mixed queue vs (b) tabs per type → lean (a) (AG-7 UX 11).
- Step 5 first value: (a) 3 accounts instantly vs (b) 10 accounts after 2 min → lean (a) (AG-7 C25).
