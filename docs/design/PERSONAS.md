# Persona coverage
> Purpose: make sure the design works for every kind of person who uses it (M29), not just one founder type · Load: warm (design + test recruiting) · Updated: 2026-12-01 · Format: dimensions → archetypes → journey adaptations → test coverage
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


"Every persona" can't be listed one by one, so coverage is built from the dimensions that change what a user needs. Every combination must map to an archetype the journey handles, and usability tests must include each archetype at least once across the two rounds.

## Dimensions (each changes the design)
| Dimension | Values |
|---|---|
| Role | founder-seller · founding GTM operator / chief of staff · first sales hire (SDR/AE) · agency / fractional GTM serving several companies · read-only stakeholder (co-founder, investor, advisor) |
| Company stage | pre-PMF (discovery) · early traction (repeatability) · scaling (team, volume) |
| Who they sell to | startups / SMB · mid-market · enterprise & regulated (banks, health, gov) |
| Sale model | B2B · B2B2C · developer/technical buyers · two-sided marketplace |
| Technical skill | non-technical · technical |
| Time for sales | under 2 h/week · ~1 h/day · full-time |
| Inbox | Google Workspace · personal Gmail · Outlook/Microsoft 365 |
| Region / law | US · EU/UK · Canada · other |
| Access needs | keyboard-only / screen reader · low vision · English as a second language |

## Archetypes (cover all combinations)
| ID | Archetype | Example | Biggest need |
|---|---|---|---|
| A | Pre-PMF technical founder | dev-tools founder pre-launch | Find which segment pulls; discovery meetings; design partners |
| B | Seed founder with traction | — | Repeatable meetings without hiring sales |
| C | Founding GTM operator | chief of staff running outbound | Speed, proof, the founder's voice, approvals routed to the founder |
| D | Non-technical solo founder (services / SMB) | agency, local B2B | Zero-setup start; plain language; no Google Cloud steps |
| E | Enterprise / regulated seller | selling to banks | Long cycles, many stakeholders, security reviews, slip alarms |
| F | Agency / fractional GTM | runs 3–10 clients | Many workspaces, separate voices/data, client approval links |
| G | First sales hire on a team | SDR/AE | Roles + permissions; founder approves high-risk sends; shared lessons |
| H | Read-only stakeholder | co-founder, investor | Pipeline, meetings, lessons at a glance; no send rights |

## Journey adaptations (what changes per archetype)
- Onboarding branches by stage: pre-PMF → discovery mode (segment hypotheses, commitment rate, interview guides); traction → pipeline mode (meetings, stages). (A, B)
- Inbox connection paths: Workspace (Internal app), personal Gmail (testing mode), Outlook; a guided wizard with screenshots, and a "send manually / copy draft" fallback so non-technical users get first value before any setup. (D, all)
- Roles: owner, approver, drafter, viewer; approval routing (operator drafts → founder approves); per-person voice profiles. (C, G, H)
- Workspaces: switcher, data and voice isolated per client, client approval link. (F)
- Deal depth: long-cycle view, stakeholder map, security/procurement pack, slip alarm. (E)
- Time budget setting: daily queue sized to the user's time (5 / 20 / 60 min). (all)
- Region gates: EU/UK notice text, sole-trader flag, CASL proof, no tracking pixels for EU/UK. (EU/UK/CA)
- Accessibility: full keyboard queue, screen-reader labels, contrast ≥ WCAG AA, plain-language mode. (access needs)

## Out of v1 (stated, not ignored)
B2C mass-marketing senders (this is 1:1 B2B outreach); non-English UI (drafts can be written in other languages later).

## Test coverage plan (D4)
Round 1 (5 sessions): A, B, C, D, E. Round 2 (5 sessions): F, G, H + repeat the two weakest from round 1. At least one non-technical and one EU/UK participant across rounds; one keyboard-only task per session.
