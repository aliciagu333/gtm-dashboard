# AG-13 Interface teardown — Brief
> Serves: R2, R29, R30, R33 · Phase: P4b design research · Template: _BRIEF_TEMPLATE (D63, D67) · Rules: _AGENT_RULES.md

Product context: an open-source dashboard where a founder (or operator, agency, sales hire, viewer — 8 archetypes) reviews and approves AI-researched accounts, evidence, drafted emails/LinkedIn notes, replies, meeting kits per deal stage, pipeline and weekly lessons. Daily review ≤20 min. Every claim sourced. Not a hackathon; we are designing the full product.

## Questions
1. Information architecture: how do best-in-class B2B tools organize navigation and objects (Attio, HubSpot, Apollo, Clay, Folk, Twenty CRM)? Left nav vs top nav, object pages, record views, list/table vs board. What works for a small team?
2. Review/approval queue patterns: unified inboxes (Instantly Unibox, Smartlead, lemlist), triage UIs (Superhuman split inbox, Linear inbox/triage, GitHub PR review), AI-draft approval (AiSDR, 11x, Artisan, HubSpot Breeze). Keyboard flows, batch actions, showing why/proof.
3. Account/evidence display: how tools show research and signals (Clay tables, Common Room, UserGems, Apollo account pages) — what makes evidence scannable and trustworthy.
4. Meeting prep + pipeline: pre-call briefs (HubSpot Breeze, Gong, Fathom, Momentum), deal boards (Attio, Pipedrive, HubSpot), stage views, deal-risk/slip indicators.
5. Onboarding to first value in AI tools (Clay, Attio, Notion AI, Linear, Instantly): steps, empty states, sample data, progressive connection of integrations.
6. Learning/insight surfaces: how tools show what's working (Instantly analytics, Gong deal insights, lemlist reports) without misleading on small samples.
7. Settings that scale to roles/teams/agencies: workspaces, permissions, approval routing (HubSpot, Attio, Smartlead agency mode).

## Evidence bar
Primary: vendor docs/help centers, product screenshots in docs, changelogs; T3: reviews (G2/Capterra/Reddit) for praise/complaints with counts. Describe patterns in words (no copying proprietary designs). High = ≥2 independent sources; vendor's own docs about its own UI = High* for "this tool does X".

## Counter-evidence
Search for complaints about each pattern (e.g. unified inbox overload, dashboards nobody uses, AI-draft approval fatigue).

## Exploration (~20%)
Patterns from outside sales (code review, email clients, finance approvals) that fit review-first work.

## Deliverables
FINDINGS.md (rules + claims table), SOURCES.md, PATTERN_LIBRARY.md: for each screen type (nav, queue, account page, evidence card, draft review, reply triage, meeting kit, pipeline, lessons, onboarding, settings) — 2–3 proven patterns, pros/cons, recommended pick with reason, persona notes.
