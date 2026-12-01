# Roadmap
> Purpose: phases, exit gates, dependencies, metric tree · Load: warm · Updated: 2026-12-01 · Format: STANDARDS.md §1

## Phases
| Phase | What | Exit gate (pass/fail) | Status |
|---|---|---|---|
| P0 Setup | Docs, standards, skills, validator, rails, git (BP-00) | Validator PASS; repo live, private excluded | done |
| P1 Research pilot | AG-3 writing + voice audit + audit | Claims tagged; audit done; template revised | done |
| P2 Full research | AG-1, 2, 4–12 + audits | FINDINGS + AUDIT each; conflicts resolved | done |
| P3 Synthesis | Playbooks, TRACEABILITY, targets | Every R# traced | done |
| P4a Founder journey | NEEDS, DESIGN_BRIEF, PERSONAS (8 archetypes), JOURNEY_MAP, prototype, TEST_PLAN; round 0 expert review (D76); founder rounds at P7 (D77) | Core tasks ≥80% unaided, UX-Lite ≥80 / SUS ≥68 floor, 0 critical; Alicia approves | design locked (D98); round 0 done (D99); founder rounds at P7 |
| P4b Feature spec | FEATURES v3.0 (154), SCREENS_SPEC, docs/spec/ (DATA_MODEL, AGENTS, GUARDRAILS_CODE, LEARNING, LINKEDIN_HELPER) + SPEC_AUDIT | Every step + R# maps to features; Alicia approves | done (D100, D101; approved M58) |
| P4c Build plan | Release slices S1–S9, build prompts BP-01…NN, eval sets (Lane research as example data), cost + ops plan | Every feature ID and guardrail ID in a prompt with tests; Alicia approves | next (new chat, D102) |
| P6 Build | Slices in Claude Code, one BP at a time, reviewer + tests each | All BPs pass acceptance + evals | after P4a gate + P4c |
| P7 Private beta | 5–10 real founders across archetypes A–H use it for 30 days | North-star + guardrail targets (set in P4c) | after core slices |
| P8 Open-source launch | Public README, self-host wizard, docs, contribution guide | Install-to-first-value <15 min for a new user | after P7 |
| (retired) P5 Lane prep, P7 48h run | Hackathon only (D75) | – | Lane research kept as example dataset |

## Build slices (P6, each shippable and tested)
S1 Foundation + onboarding + first value (paste site → 3 evidenced accounts) · S2 Research engine (accounts, people, evidence cards, scoring) · S3 Drafting (voice, tone, writing standard, reviewer) + daily review queue · S4 Sending + guardrails + GTM setup tracker (inbox wizard, caps, opt-out, suppression) · S5 Replies + booking (triage, suggested replies, booking link, reminders) · S6 Meeting kits + pipeline through close (stage kits, slip alarm, deals) · S7 Learning loop + improvement suggestions · S8 Roles, teams, agency workspaces, viewer · S9 Open-source hardening (self-host, BYOK, cost meter, docs).

## Post-beta backlog (R34 — nothing deferred is dropped)
Source: docs/design/FEATURES.md v3.0 (rebuilt from it by script on 2026-12-01, D104). Rule: build during/after P7 in this order; any removal needs Alicia's OK and a D#. The P4c build plan assigns every ID below (and every Must ID and GC- ID) to a build prompt; the P4c validator coverage check fails on any gap.
- **Now built in P6b before the investor demo (R36, D110; Should, 38 after plain-language mode became Must by D111):** F-S1-03 · F-S1-09 · F-S1-12 · F-S1-14 · F-S2-10 · F-S2-14 · F-S2-15 · F-S2-17 · F-S2-19 · F-S2-21 · F-S3-05 · F-S3-12 · F-S3-13b · F-S3-16 · F-S4-14 · F-S4-17 · F-S5-05 · F-S5-06 · F-S5-07 · F-S5-08 · F-S5-09 · F-S5-11 · F-S6-05 · F-S6-11 · F-S6-12 · F-S6-16 · F-S6-17 · F-S7-04 · F-S7-06 · F-S7-07 · F-S7-08 · F-S8-07b · F-S8-08 · F-S8-12 · F-S8-14 · F-S8-15b · F-S9-01 · F-S9-08
- **Split rows (Must part in core slices, Should part in beta, 8):** F-S1-11 (Must; ⌘K Should) · F-S2-05 (Must; group view Should) · F-S3-08 (Must; estimate Should) · F-S4-01 (Must; Outlook Should) · F-S5-04 (Must; slots Should) · F-S6-01 (Must (discovery, demo); Should (later stages)) · F-S6-08 (Must; editing Should) · F-S9-04 (Must; toggles Should)
- **Now built in P6c before the demo (R36, D110; Later, 7):** F-S2-12 · F-S6-10 · F-S6-13 · F-S8-09 · F-S8-11 · F-S9-06 · F-S9-07
- **Also logged:** F-S9-01 self-host becomes Must for P8 launch; several mailboxes per workspace; FEATURES_AUDIT optional items not yet applied.
- **P4c research tasks:** watch-list refresh cost at 2,000 accounts (AG-22 weakness); free-source rate limits as settings (Companies House 600/5 min, EDGAR 10/s with founder User-Agent).
- **Done:** LinkedIn assisted-send path (decided in D100, docs/spec/LINKEDIN_HELPER.md); Thompson-sampling allocation (specified in docs/spec/LEARNING.md §3).

## Critical path
P4c → P6 S1–S9 → P7 (incl. founder usability rounds) → pre-launch design pass (D85) → P8. P4b and P4c may start while founder testers are recruited (D76).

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
| A1 | Cold email + LinkedIn is the fastest path to meetings for Lane's audiences | AG-1/AG-2 channel evidence by audience (D43) | weakened: events/warm paths likely higher yield per hour (AG-7 C33, AG-2 C18 — both Low); test in P5 |
| A2 | 50 accounts can hit a strong meetings target | AG-5 forecast (R22) | not supported cold-only (48h median 1, D68) → add warm/network/event channels |
| A3 | Personal Gmail is deliverable at the needed volume | AG-2 deliverability research (D25) | holds at ≤30/day from an existing warm mailbox; custom-domain Workspace replies ~2x freemail (AG-2 C19, correlational); decision pending with Alicia |
| A4 | Desk research finds Lane's real buyers | Compare with Lane's customers/partners (Highnote, a direct bank, Visa) and CTO's ICP view (D44, D46) | open |
| A6 | Marketing companies are a strong Lane segment | Segment evidence + discovery calls (CTO doubted it; D46) | open |
| A7 | Founders trust AI-written talk tracks | Founder demand interviews + P4a tests | open — evidence supports founder-in-loop form only (AG-1); interviews pending |
| A8 | Buyers accept an AI notetaker on calls | AG-11 evidence + Lane calls | no data; default = post-call notes (D68) |
| A9 | Lane deals close via pilot + compliance review | AG-11 + Lane CTO | partly supported: banks 9–18 months + due diligence (AG-11 C25–C27); startups via paid design-partner pilots |
| A10 | Founders want to hand off selling, not get better at it | Founder demand interviews | weakened: outsourcing pre-PMF fails per practitioners (AG-1 C5–C7); interviews pending |
| A5 | The 48h build won't delay hour-1 sending | Runbook: sending uses prepared drafts, independent of the build | open |

## Chat map (D52)
Done: setup + plan · research P1–P2 · synthesis, journey, design, stage research, P4b spec (planning chat ending 2026-12-01, D102). Next: P4c build-plan chat (started from docs/HANDOFF.md; Understanding brief audited, D104) · Claude Code: build (P6). Lane prep P5 retired (D75).
