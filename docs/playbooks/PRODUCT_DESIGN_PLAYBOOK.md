# Product design playbook
> Purpose: how Claude designs any new product experience end to end (first use: the founder journey, P4a) · Load: warm (read before any design work) · Updated: 2026-11-30 · Format: STANDARDS §11 (rules → why → steps → templates)

## Rules (follow without being asked)
1. Evidence before ideas. Every design choice cites research, founder input, or test results; judgment is labeled.
2. Diverge, then converge, twice (Double Diamond: Discover → Define → Develop → Deliver).
3. Design for the founder's job, by stage: pre-PMF founders need discovery (R28); post-PMF founders need repeatable meetings (R15).
4. One precise first-value event, reached in the first session. Draft: "founder sees ranked accounts with sourced evidence of why each needs their product." Target: under 30 minutes (judgment; test it).
5. Review-first: the founder's daily job is approving. Target: a day's approvals in ≤10 minutes (judgment; test it).
6. Every screen answers three questions: what happened, why (evidence), what's next. Lessons are visible at every step (R2).
7. No feature without a journey step. Anything that maps to no step is cut or moved to "later".
8. Test with real founders in small rounds; fix; retest. Don't ship a design no founder has used.

Evidence for rules 2, 4, 8: D51, D55.

## Steps, outputs and gates
| Step | Claude does | Output (in design/) | Gate |
|---|---|---|---|
| D1 Discover (during P2) | Pull founder needs, competitor onboarding/workflows, complaints from AG-7/AG-8 + founder input | NEEDS.md | ≥3 sources per top pain |
| D2 Define | Personas by stage; job statements ("When I…, I want to…, so I can…"); first-value event; success metrics; design principles | DESIGN_BRIEF.md (1 page) | **Alicia approves** |
| D3 Develop | Journey map (below); 2–3 alternatives for risky steps; pick with evidence; storyboard; clickable prototype as a Design artifact; reviewer agent checks against rules + R1–R30 | JOURNEY_MAP.md, prototype link | Every journey step has a screen; every R# maps to a step |
| D4 Deliver | Test plan + script; Alicia runs 5 founder sessions (records with Otter); Claude analyzes transcripts → fixes → round 2 | TEST_PLAN.md, TEST_FINDINGS.md, final journey | Core-task success ≥80%; SUS ≥80; 0 critical issues; **Alicia approves** → P4b |

## Journey skeleton (starting point, refined in D3)
Hear about it → sign up → connect email → describe product (or paste site/docs) → stage detected + confirmed → segments/ICP drafted with evidence → **FIRST VALUE: ranked evidenced accounts** → choose tone (recommended) → review drafts → batch approve → send / queue LinkedIn → replies sorted + drafted → meeting booked + pre-call brief → outcome logged → lessons + improvement suggestions → GTM setup tracker → scale (more segments, seats, paid data).

## Usability session template (Alicia runs; Claude prepares)
Intro (2 min) → background questions (3) → 4–5 tasks, think aloud (e.g. "set up for your company", "find your best 10 accounts and tell me why they fit", "approve today's messages", "find out why last week's emails didn't get replies") → SUS (10 questions) → 2 open questions (most/least valuable). Record with Otter; send the transcript to Claude.
