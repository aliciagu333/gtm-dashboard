# Index
> Purpose: map of every file and when to load it · Load: hot · Updated: 2026-11-30 · Format: STANDARDS.md §1

## Hot — read at every chat start (≤2,000 words total)
INDEX.md · PROTOCOL.md · REQUIREMENTS.md · STATUS.md

## Warm — read when the task touches it
- STANDARDS.md — formats, IDs, lifecycle, KPIs, Resolution Loop, evidence, reply + prompt formats
- DECISIONS.md — every decision/resolution (conclusion + why)
- ASK_LEDGER.md — every ask, done-test, status
- ROADMAP.md — phases, gates, dependencies, metric tree
- RESEARCH_PLAN.md — agents AG-1…9 and output contract
- PRODUCT_SCOPE.md — everything the dashboard will do
- HANDOFF.md — first message for a new chat
- playbooks/ — PRODUCT_DESIGN_PLAYBOOK, WRITING_STANDARD, HACKATHON_PLAN (retired, D75). Research deliverables used as playbooks (not copied, D57): AG-10 AGENT_DESIGN_PLAYBOOK, AG-6 GUARDRAILS, AG-4 REPLY_PLAYBOOK, AG-11 MEETING_KIT_SPEC + CLOSING_PLAYBOOK, AG-2 ACCOUNT_SCORING, AG-5 LEARNING_LOOP_SPEC + METRICS, AG-7 UX_PRINCIPLES, AG-12 TECH_DESIGN, AG-8 COMPETITOR_MATRIX
- TRACEABILITY.md — every R# → evidence + decisions
- design/ — NEEDS, DESIGN_BRIEF, PERSONAS, JOURNEY_MAP (P4a; prototype, test plan, findings follow)

## Cold — open only for a specific need
- private/USER_MESSAGES_VERBATIM.md — Alicia's exact words (gitignored)
- private/superseded/, private/archive-*/ — old versions (gitignored)
- research/AG-*/ — briefs, findings, sources, audits · research/_BRIEF_TEMPLATE.md (every new brief)
- prompts/ — BP-NN build prompts (_TEMPLATE.md)
- tests/ — HANDOFF_TEST.md, SKILL_TRIGGER_TESTS.md
- scripts/ — log_message.py, validate_context.py
- CLAUDE.md, .claude/ — Claude Code rules, settings, reviewer agent, execute-build-prompt skill
