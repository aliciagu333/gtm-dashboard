# AG-18 Brief — Design principles: simple, transparent, proactive, customizable agent product
> Serves: R29, R30 · Budget: ≤40 web calls · Output: FINDINGS.md, SOURCES.md, PRINCIPLES.md (returned as text) · Rules: research/_AGENT_RULES.md

## Context
We are reorganising ~130 features into 3 screens (Today = what needs you; Accounts; Meetings as calendar cards) + settings, with most work done by background agents. The founder must find it very easy, yet understand what the agents are doing and why results are good; it should be proactive and customizable. Prior research already covers HAX/PAIR, progressive disclosure, Shneiderman's mantra, Few, Cowan, approval fatigue — do not repeat; build on them.

## Questions
1. Agentic UX (2024–26): best-evidenced patterns for showing what background agents did and why without overwhelming (activity summaries, "explain this", audit trails, plans before acting, status/progress). Sources: NN/g, Microsoft, Google PAIR, Apple HIG, Smashing, academic CHI/CSCW 2024–26, product teardowns.
2. Proactive agents: when to interrupt vs batch vs stay quiet (mixed-initiative — Horvitz; attention/interruption research; notification studies); proactive suggestion acceptance; how to make proactivity feel helpful not noisy.
3. Simplicity with power: customization without clutter (sensible defaults, settings tiers, "advanced" sections, templates/presets, natural-language configuration of agents); evidence on how many users change defaults.
4. Trust calibration in automated systems over time (automation levels — Parasuraman/Sheridan; levels of autonomy; earning autonomy); per-batch approval vs per-item.
5. Information architecture for agent products: task-based vs object-based navigation; "inbox zero" style home; calendar/card views for scheduled items; what counts as one screen.
6. Measurable ease-of-use checks we can run pre-build: 5-second test, first-click test, click/time budgets, SUS/UMUX-Lite benchmarks, cognitive walkthrough.

## Personas
Note which archetypes each finding affects: A pre-PMF technical founder, B seed founder, C GTM operator, D non-technical solo founder, E enterprise/regulated, F agency, G sales hire, H viewer.

## Return format
=== FILE: FINDINGS.md === (conclusions + claims table), === FILE: SOURCES.md ===, === FILE: PRINCIPLES.md === (numbered design principles for our product, each: rule, why (claim IDs), how it shows up on Today / Accounts / Meetings / settings / back end, how we test it). Paraphrase; no quote over 15 words.
