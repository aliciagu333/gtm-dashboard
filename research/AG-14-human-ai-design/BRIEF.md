# AG-14 Human-AI interaction + design foundations — Brief
> Serves: R1, R2, R29, R30, R33 · Phase: P4b design research · Template: _BRIEF_TEMPLATE (D63, D67) · Rules: _AGENT_RULES.md

Product context: same as AG-13 (review-first AI outbound + meeting-to-close dashboard for 8 archetypes incl. non-technical founders, agencies, read-only viewers; EU/UK users; accessibility needs).

## Questions
1. Microsoft HAX 18 guidelines and Google PAIR People+AI Guidebook: which apply to an AI that researches, drafts and suggests changes? Turn each into a concrete UI rule for this product.
2. Trust + explanation: best evidence on showing sources, uncertainty/confidence, AI mistakes, corrections and undo (build on AG-7 C23/C24 automation-bias findings; don't repeat them).
3. Small-sample metrics: how to display rates with few events honestly (intervals, "too early to tell", denominators); dashboard design research (e.g. Few, Tufte-informed practice, recent HCI studies).
4. Accessibility: WCAG 2.2 AA requirements most relevant to dense dashboards, keyboard queues, tables, charts, color; plain-language guidance.
5. Information architecture for multi-role apps: role-based navigation, permissions UI, workspace switching, approval routing — research or strong practitioner sources.
6. Design system + component library for a Next.js app built with Claude Code: compare shadcn/ui (Radix), Mantine, Chakra, Tremor (charts), Headless UI on accessibility, density, license, maintenance in 2026.
7. Notification + time-budget design: daily digest vs real-time alerts; avoiding attention overload.

## Evidence bar
T1: HCI papers, W3C/WAI, Microsoft/Google official guidelines; T2: design-system docs; T3: practitioners. High per D67.

## Counter-evidence
Search where these guidelines failed or conflict (e.g. confidence displays that increased over-reliance).

## Exploration (~20%)
Anything that changes how an AI-assisted review product should feel.

## Deliverables
FINDINGS.md, SOURCES.md, DESIGN_RULES.md: numbered UI rules (HAX/PAIR-derived, trust, metrics display, a11y, IA/roles, notifications) each with claim IDs, plus a recommended component library + chart library with reasons.
