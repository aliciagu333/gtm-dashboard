# Rules for every research agent (gtm-dashboard, P2)

Project: an open-source, self-learning outbound GTM dashboard for ANY founder (industry/size agnostic). An AI agent finds high-value accounts and the best people, gathers sourced evidence they need the product, drafts human-quality email + LinkedIn messages (founder approves each account's whole sequence once and every reply individually; LinkedIn Send always pressed by the founder, a browser agent may paste — D83/D84; ≤30 sends/day ramping from 10; opt-outs automatic within 48h), books 15-min meetings, then equips the founder for EVERY pipeline meeting through close (brief, talk track, questions, objections, proof, next step), and learns from every outcome. Demo founder: Lane (agent payments startup, pre-PMF, ~1 year old). This is our own product (R33); success = founders of every archetype booking qualified meetings and closing deals.

Lane public-safe context (getonlane.com): "financial infrastructure of the agentic web" — agent payments (scoped cards/embedded wallet, user's own card funds purchases, merchants adopt nothing), MCP monetization (auth, pricing, billing), merchant tools (product feeds for AI shopping platforms, checkout APIs). Core problem: an automated process spending money that needs controls + oversight; agent must buy the exact right item and spend must be validated before authorization. Segment hypotheses: H1 consumer personal-assistant/shopping agents (B2B2C), H2 agent platforms + MCP tool sellers, H3 card issuers/issuing platforms/banks, H4 travel/booking/procurement agents, H5 marketing/ad-buying agents, H6 expense/AP/B2B purchasing agents, H7 merchants wanting to be buyable by AI agents.

## Evidence protocol
- Tiers: T1 official/regulatory/academic/large disclosed data · T2 vendor benchmarks (note bias, n) · T3 practitioners with real numbers, reviews · T4 SEO blogs (avoid).
- Confidence: High = ≥2 INDEPENDENT sources (different authors/datasets) incl. one T1/T2 · Med = one good source · Low = judgment. Label your own judgment as judgment.
- Every claim: URL, date, tier, n (sample size/data period/audience), stated vs inferred, confidence. Note when sources use different metric definitions/denominators.
- Seek counter-evidence (≥2 targeted searches). Prefer 2025–2026. Verify tools still exist + current pricing.
- Never quote more than 14 words from any source; paraphrase.
- Do NOT name Lane's customers/partners; no personal data about private individuals in public files.

## Output (write files to your folder /home/claude/research/AG-N-name/)
- FINDINGS.md: title + "> Serves: R# · Run: 2026-11-30"; ## Conclusions (numbered rules/answers, each labeled with claim IDs, judgment labeled L); ## Claims table | C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |; ## Exploration (off-brief findings that change strategy); ## Surprises; ## What would change our strategy; ## Unanswered / weak.
- SOURCES.md: S# — title URL.
- Any extra deliverable your brief names.
- Lane-specific non-public reasoning, if any: LANE_PRIVATE.md.
Reserve ~20% effort for exploration. Be thorough (aim 15–30 searches/fetches). Return ≤250 words: top conclusions + file paths.
