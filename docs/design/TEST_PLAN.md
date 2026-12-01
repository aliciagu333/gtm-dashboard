# Usability test plan (P4a D4)
> Purpose: how Alicia runs founder sessions on the prototype and how results are scored · Load: warm · Updated: 2026-12-01 · Format: PRODUCT_DESIGN_PLAYBOOK session template

Prototype: https://claude.ai/artifact/82N8VxMxSHGNWvKT19qGzx (share a view link; all companies are sample data).
Recruit per PERSONAS.md: round 1 = archetypes A, B, C, D, E; round 2 = F, G, H + the two weakest from round 1. 30 min each, on a call with screen share. Record with Otter only after asking: "Is it OK if I record so I can review it later?"

## Script
1. Intro (2 min): "We're testing the design, not you. Think out loud. There are no wrong answers."
2. Background (3 min): How do you find and reach new customers today? How much time a week? What tools?
3. Tasks (15 min) — say each task, then stay quiet:
   T1 "Set it up for your company, as if you had 20 minutes a day." (Setup)
   T2 "Find your best accounts and tell me why each one fits." (Accounts)
   T3 "Deal with today's queue." (Today) — watch: do they read the proof before approving?
   T4 "You have a meeting tomorrow. Get ready for it." (Meetings)
   T5 "Find out what worked last week and decide what to change." (Last week card / weekly email)
   For F, G, H: sign in with the agency Admin / Member / Viewer test accounts (real roles, no "Viewing as" switch). Prototype: docs/design/style-preview-v11.html for Today; other screens per SCREENS_SPEC.md (D99).
4. SUS (5 min): the 10 standard System Usability Scale statements, 1–5.
5. Close (3 min): What was most valuable? What was least valuable or confusing?

## Scoring (Claude does from transcripts)
Task success per task (unaided / with a hint / failed), time on task, errors, quotes; SUS score; issues by severity (critical = blocks the task, major = slows or misleads, minor = cosmetic). Gate: core-task success ≥80%, UX-Lite ≥80 with SUS ≥68 floor (DESIGN_V2 §7), 0 critical issues.
