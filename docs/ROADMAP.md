# Roadmap
> Purpose: phases, exit gates, dependencies, metric tree · Load: warm · Updated: 2026-11-30 · Format: STANDARDS.md §1

## Phases
| Phase | What | Exit gate (pass/fail) | Depends on |
|---|---|---|---|
| P0 Setup | Docs, standards, skills, validator, rails | Validator PASS; handoff test ready | – (done) |
| P1 Research pilot | AG-3 Writing & persona + Gmail voice audit; audit; fix brief template | 100% claims tagged (§7); audit done; template revised | P0 |
| P2 Full research | AG-1, 2, 4–12 in parallel + founder demand interviews (D61) + audits | Every agent FINDINGS + AUDIT; conflicts resolved as D# | P1 |
| P3 Synthesis | Playbooks: WRITING_STANDARD + tone library, STAGE_PLAYBOOKS, CLOSING_PLAYBOOK, PM_TRACKER spec, COMPETITOR_MATRIX; TRACEABILITY; meetings target + forecast | Every R# traced to evidence; target set | P2 |
| P4a Founder journey | Run docs/playbooks/PRODUCT_DESIGN_PLAYBOOK.md: jobs-to-be-done, journey map (first visit → onboarding → first value → daily review → meetings → learning → scale), storyboard, clickable prototype (Design artifact), 2 rounds of ~5-founder usability tests | Founders complete core tasks unaided; top issues fixed; Alicia approves | P3 |
| P4b Feature spec | Feature map from the journey (demo-real / mocked / later), agent design from AGENT_DESIGN_PLAYBOOK (AG-10), data model, learning loop, guardrails | Every journey step maps to features; Alicia approves | P4a |
| P5 Lane prep | ICPs for 4 audiences, accounts ≥ target, contacts, evidence, drafts in recommended tone | Every account has sourced evidence; drafts pass WRITING_STANDARD | AG-1, AG-2, AG-3 audited (can overlap P3–P4) |
| P6 Build | BP-00 … BP-NN in Claude Code | All prompts pass acceptance tests | P4b (BP-00 anytime) |
| P7 48h run | Send hour 1, replies, booking, learning loop | Meetings booked (calendar proof) | P5, P6 |
| P8 After | Open-source release, paid tools, phone | Public README; roadmap | P7 |

## Critical path
P1 → P2 → P3 → P4a → P4b → P6 → P7. Speed-ups: BP-00 runs during P1; P5 starts once AG-1/2/3 are audited.

## Metric tree (every action names the node it moves)
Closed deals = qualified meetings × stage-to-stage conversion (discovery → pilot/proposal → close) (R32)
Qualified meetings booked = positive replies × booking rate × show rate
positive replies = delivered messages × reply rate × positive share
delivered messages = contacts × deliverability (sender health, limits, verified emails)
contacts = accounts × contacts per account (buying committee)
reply rate ← relevance (evidence quality, persona match, tone, timing, sequence order)

## Strategy checkpoints (D42)
Pre-mortem ("it's after the hackathon and we booked almost no meetings — why?") + assumption review at: end of P1 · before P5 · before P7. Results become D# rows and may change the plan.

## Assumption register (test, don't trust)
| # | Assumption | Test | Status |
|---|---|---|---|
| A1 | Cold email + LinkedIn is the fastest path to meetings for Lane's audiences | AG-1/AG-2 channel evidence by audience (D43) | open |
| A2 | 50 accounts can hit a strong meetings target | AG-5 forecast (R22) | open |
| A3 | Personal Gmail is deliverable at the needed volume | AG-2 deliverability research (D25) | open |
| A4 | Desk research finds Lane's real buyers | Compare with Lane's customers/partners (Highnote, a direct bank, Visa) and CTO's ICP view (D44, D46) | open |
| A6 | Marketing companies are a strong Lane segment | Segment evidence + discovery calls (CTO doubted it; D46) | open |
| A7 | Founders trust AI-written talk tracks | Founder demand interviews + P4a tests | open |
| A8 | Buyers accept an AI notetaker on calls | AG-11 evidence + Lane calls | open |
| A9 | Lane deals close via pilot + compliance review | AG-11 + Lane CTO | open |
| A10 | Founders want to hand off selling, not get better at it | Founder demand interviews | open |
| A5 | The 48h build won't delay hour-1 sending | Runbook: sending uses prepared drafts, independent of the build | open |

## Chat map (D52)
Chat 1 (this): setup + plan · Chat 2: research P1–P2 · Chat 3: synthesis + journey P3–P4a · Chat 4: feature spec + build prompts P4b/P6 · Chat 5: Lane prep P5 (parallel to chat 4) · Claude Code: build.
