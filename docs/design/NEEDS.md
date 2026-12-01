# Founder needs (P4a D1 Discover)
> Purpose: evidenced founder pains the dashboard must solve · Load: warm (design work) · Updated: 2026-11-30 · Format: PRODUCT_DESIGN_PLAYBOOK D1 (≥3 sources per top pain)
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


Gap: no founder interviews yet (founder demand unmeasured, AG-1 conclusion 4). Interviews (INTERVIEW_GUIDE) will confirm, re-rank or kill these.

| # | Pain | Evidence (≥3) | Design implication |
|---|---|---|---|
| N1 | No time for outbound; it competes with building | AG-1 C11 (48% of sellers lack bandwidth); AG-1 C6 (founder-led sales lasts 1–2 yrs); AG-7 C20 / AG-10 C23 (even good AI SDR use needs 15–20 h/week oversight) | Daily work = one short review queue; Claude does research + drafting |
| N2 | Tool sprawl and cost surprises | AG-8 conclusion 1 (6-layer stack, ~$300–1,000+/mo); AG-7 C26 (Clay credit burn = top complaint 42%); AG-8 audit (expiring credits, upfront contracts) | One workflow; live cost meter; BYOK; open source |
| N3 | AI output they can't trust (wrong facts, generic copy) | AG-7 C17, C19; AG-10 C19 (11x hallucination complaints); AG-3 C15/C28 (readers punish known-AI copy; 69% bothered) | Every claim on an evidence card; founder voice; founder approves all |
| N4 | Slow, confusing setup | AG-7 C25 (avg TTV ~1.5 days, top quartile <5 min); AG-7 C26 (learning curve 28%); AG-8 (enterprise AI SDRs 2–3 weeks, white-glove onboarding) | Paste URL → 3 evidenced accounts in <5 min; connect tools only when needed |
| N5 | Fear of burning the domain / breaking rules | AG-6 C10–C17; AG-12 C20 (suspension triggers); AG-7 C19 (deliverability collapse); AG-2 C30–C37 (scraping + privacy law) | Guardrails on by default; caps; setup tracker blocks unsafe sending |
| N6 | Meetings don't turn into deals | AG-7 C21 (29% saw no close-rate change with AI); AG-11 C7 (40–60% of deals end in no decision); AG-1 C9 (buyers validate with humans at decision points) | Meeting kit per stage, slip alarm, next-step discipline |
| N7 | Pre-PMF: unsure who the customer is | AG-1 C3–C5 (discovery, not pipeline); AG-1 C26 (crowded, unfunded buyers); D46 (Lane's own ICP uncertainty) | Segments as testable hypotheses; commitment rate per meeting; segment scoreboard |
| N8 | Review fatigue → rubber-stamping | AG-7 C23, C24 (automation bias); AG-7 S33–S35 (approval fatigue); AG-6 C8 | Evidence-first cards, cheap edits, forced checks only on facts, risk tiers |
