# Index
> Purpose: map of every file and when to load it · Load: hot · Updated: 2026-12-01 · Format: STANDARDS.md §1

## Hot — read at every chat start (≤2,000 words total)
INDEX.md · PROTOCOL.md · REQUIREMENTS.md · STATUS.md

## Warm — read when the task touches it
- STANDARDS.md — formats, IDs, lifecycle, KPIs, Resolution Loop, evidence, reply + prompt formats
- DECISIONS.md — every decision/resolution (conclusion + why)
- ASK_LEDGER.md — every ask, done-test, status
- ROADMAP.md — phases, gates, dependencies, metric tree
- RESEARCH_PLAN.md — research agents and output contract (AG-1…AG-22 done; round0 reviews in research/round0/)
- PRODUCT_SCOPE.md — everything the dashboard will do
- HANDOFF.md — first message for a new chat
- playbooks/ — PRODUCT_DESIGN_PLAYBOOK, WRITING_STANDARD, HACKATHON_PLAN (retired, D75). Research deliverables used as playbooks (not copied, D57): AG-10 AGENT_DESIGN_PLAYBOOK, AG-6 GUARDRAILS, AG-4 REPLY_PLAYBOOK, AG-11 MEETING_KIT_SPEC + CLOSING_PLAYBOOK, AG-2 ACCOUNT_SCORING, AG-5 LEARNING_LOOP_SPEC + METRICS, AG-7 UX_PRINCIPLES, AG-12 TECH_DESIGN, AG-8 COMPETITOR_MATRIX
- TRACEABILITY.md — every R# → evidence + decisions
- BUILD_PLAN.md — P4c map: every F-/GC- ID → slice → BP, in run order (validator checks coverage)
- OPS_COST.md — cost caps, model-use, ops and incident defaults, P7 targets · content/TIPS.md — tip library (BP-24) · PROMPT_REVIEW_2026-12-01.md — close-out review (D115)
- spec/EVALS.md — eval sets E1–E10 · spec/TOOL_CHOICES.md — old vendor choices (superseded by D118)
- spec/FOUNDATION_ZERO_COST.md, ARCHITECTURE_V2_INTEGRITY.md — $0 design (D118)
- **Build references (source of truth, D102):** listed in CLAUDE.md "Build references" — design/SCREENS_SPEC, DESIGN_V2, FEATURES, STAGE_PLAYBOOKS, UI_COPY, STYLE_TOKENS + tokens.css, PERMISSIONS, style-preview-v11.html; spec/DATA_MODEL, AGENTS, GUARDRAILS_CODE, BUG_PREVENTION, LEARNING, LINKEDIN_HELPER, SPEC_AUDIT; design/ROUND0_REVIEW
- design/ history (superseded where they conflict): NEEDS, DESIGN_BRIEF, PERSONAS, JOURNEY_MAP, IA, FLOWS(_AUDIT), FEATURE_MAP, FEATURES_AUDIT, WIREFRAMES, TEST_PLAN, archive/

## Cold — open only for a specific need
- private/USER_MESSAGES_VERBATIM.md — Alicia's exact words (gitignored)
- private/superseded/, private/archive-*/ — old versions (gitignored)
- research/AG-*/ — briefs, findings, sources, audits · research/_BRIEF_TEMPLATE.md (every new brief)
- prompts/ — BP-NN build prompts (_TEMPLATE.md)
- tests/ — HANDOFF_TEST.md, SKILL_TRIGGER_TESTS.md
- scripts/ — log_message.py, validate_context.py
- CLAUDE.md, .claude/ — Claude Code rules, settings, reviewer agent, execute-build-prompt skill
