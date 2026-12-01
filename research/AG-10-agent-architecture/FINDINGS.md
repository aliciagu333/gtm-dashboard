# AG-10 Agent architecture for the self-learning outbound GTM dashboard
> Serves: R2, R5, R31 · Run: 2026-11-30 · Saved by orchestrator from agent text return · Metric used by each source noted in table.

## Conclusions
1. Workflows (fixed code paths) by default; an agent only where the next step can't be known in advance; add autonomy only when it measurably helps. [C1–C3] High
2. Parallel agents only for reading; one writer for drafts, scores, meeting kits (parallel writers make conflicting hidden assumptions). [C6b, C7, C8, C34] High
3. Agents ~4x chat tokens; multi-agent ~15x; token use explained ~80% of research-quality variance → spend it only on evidence gathering (inference, L). [C4–C6] Med (single source)
4. Coordinated agents: default to centralized verification (independent ~17x error amplification vs ~4x centralized; +80.8% on financial reasoning, −39% to −70% on sequential tasks; counter: decentralized best on BrowseComp-Plus web navigation, +9.2% → test both for research workers). [C10, C11] High
5. One agent with a few clearly different skills over many named sub-agents; split only when tool choice or prompt branching breaks. [C3, C12, C13, C21] Med-High
6. Job by job (L on C1–C22): find accounts = workflow + read-only research agent per candidate; find people = vendor waterfall + agent for gaps (C22); verify contacts = deterministic, no LLM; gather evidence = agent (orchestrator + parallel workers, ≤2k-token cards, citation check, C15, C17); score = LLM fills form, code scores, "Unknown" allowed (C16); draft = single writer prompt chain (C8, C23, C24); quality check = clean-context reviewer + rules → founder (C9, C23, C32); classify replies = routing workflow, non-routine → founder (C1, C25); meeting kit = prompt chain over KB + 1 fresh research call (C8, C11); learn = scheduled batch proposing founder-approved changes, no self-modifying prompts (C16, C23).
7. Few, combined, human-readable, token-capped tools (11x's 10–20-tool single agent looped). [C14, C18] High
8. Memory = external knowledge base of evidence cards (URL, retrieved date, ≤14-word quote, claim); pass references not raw text; checkpoints; stable context up front, rest fetched on demand. [C15, C17] Med-High
9. Evals: 20–50 real cases; grade outcomes; customer-facing must pass every run over k runs; calibrate AI grader to founder ratings. [C16, C17, C21] High
10. Founder approves every send; hard stops before irreversible/financial/promising actions; reviewer is the bottleneck. [C23, C24, C27, C32] High
11. Founder-readable observability: full trace kept; per-run card (what happened / found / unsure / lesson) + weekly pulse; rising thumbs-down = incident. [C17, C20, C21] Med (format L)
12. ~$0.5–1.5 per account in model + search (excl. data vendors; assumptions: 8–10 searches, ~150–250k cumulative input, ~10k output; compare AG-7's ~$0.20–0.25 with Exa + Haiku/Sonnet split); constraints are founder review time and sender reputation. [C30, C31] Low (L)
13. Platform rules: Gmail <0.1% spam, never 0.3%; SPF/DKIM/DMARC; unsubscribes; rejections since Nov 2025. LinkedIn bans bots/scraping → manual. [C28, C29] High Gmail / Med LinkedIn

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Workflows = predefined paths; agents direct own steps; start simple; patterns: chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer | S1 | 2024-12-19 | T2 | guidance | Stated | Med |
| C2 | Agents fit judgment calls, brittle rules, unstructured text; else deterministic code | S4 | 2025 | T2 | guidance | Stated | Med |
| C3 | Max out one agent first; split when prompts get conditional or tools overlap; manager vs decentralized patterns | S4 | 2025 | T2 | guidance | Stated | Med-High |
| C4 | Agents ~4x chat tokens; multi-agent ~15x | S2 | 2025-06-13 | T2 | n/a | Stated | Med |
| C5 | Opus lead + Sonnet sub-agents beat single Opus by 90.2% (internal research eval) | S2 | 2025-06-13 | T2 | n/a | Stated | Med |
| C6 | Token use explained ~80% of BrowseComp variance; +tool calls + model → 95% | S2 | 2025-06-13 | T2 | BrowseComp | Stated | Med |
| C6b | Multi-agent poor fit for shared-context/interdependent tasks or low-value tasks | S2, S5 | 2025-06 | T2 | guidance | Stated | High |
| C7 | Parallel sub-agents built mismatched pieces; share full traces | S3 | 2025-06-12 | T2 | anecdote | Stated | Med |
| C8 | Reading parallelizes, writing conflicts; single agent writes report | S5 | 2025-06-16 | T2 | synthesis | Stated | Med |
| C9 | Single-threaded writing; Devin Review on Devin's own PRs found ~2 bugs/PR, ~58% severe (not credited to clean context alone) | S6 | 2026-04-22 | T2 | n/a | Stated | Med |
| C10 | MAST: 14 failure modes, 3 groups; 1,600+ traces, 7 frameworks, κ 0.88 (on 150 traces; venue unverified) | S7 | 2025-10-26 | T1 | 1,600+ traces | Stated | High |
| C11 | v2 (180 configs): error amplification 17.2x independent vs 4.4x centralized; adding agents hurts above ~45% single-agent score; +80.8% Finance-Agent only; sequential −39% to −70%; decentralized best on BrowseComp-Plus (+9.2%) | S8 | 2025-12 (v2) | T1 preprint | 180 configs (v3: 260) | Stated | High |
| C12 | Single agent with skills competitive at lower cost; skill selection collapses with similar skills | S9 | 2026-01-08 | T1 preprint (abstract) | n/s | Stated | Med |
| C13 | Multi-agent distilled into one agent+skill: 1.4–8x cheaper, up to 15x faster, accuracy −2 to +28 pts | S10 | 2026-04 | T1 preprint | 13 pairs | Stated | Med |
| C14 | Tool design: consolidate, prefix names, readable output, concise/detailed modes, truncate (25k cap), actionable errors, evaluate tools | S11 | 2025-09-11 | T2 | guidance | Stated | Med |
| C15 | Context rot; just-in-time retrieval, compaction, external notes, sub-agents return 1–2k-token summaries | S12 | 2025-09-29 | T2 | guidance | Stated | Med-High |
| C16 | Evals: 20–50 tasks from real failures; grade outcomes; pass^k (75% → ~42% for 3); calibrate graders, "Unknown" option | S13 | 2026-01-09 | T2 | guidance | Stated | Med |
| C17 | Citation agent maps claims to sources; checkpoints; rainbow deploys; effort scaling; failure modes (too many sub-agents, endless search, SEO farms, vague delegation) | S2 | 2025-06-13 | T2 | production | Stated | Med |
| C18 | 11x: single ReAct agent with 10–20 tools looped; 15-node workflow rigid; moved to supervisor + sub-agents; "~2%" reply = ~0.7% (21k/3M) | S14 | 2025 | T3 | company-reported | Stated (ratio inferred) | Med |
| C19 | 11x non-customer logos; alleged 70–80% loss vs claimed 79% retention; hallucination complaints | S15 | 2025-03-24 | T2 press | ~24 sources | Stated | Med |
| C20 | Unify: plan/reflect/tools loop; parallel scraping; live UI steps; evals on hundreds of labeled cases | S16 | 2024-10-08 | T2 | eng post | Stated | Med (dated) |
| C21 | Apollo: supervisor+sub-agents → one agent with skills; rubric evals, 50–200 outputs × 2 reviewers, golden tests, weekly pulse; >8% thumbs-down over 7 days = P1; accuracy 20–30% → 80% bar | S17 | 2026-07-21 | T2 | case study | Stated | Med |
| C22 | Clay: provider waterfall (claims 80–95% coverage) then Claygent per row | S18 | undated | T2 | vendor claim | Stated | Med |
| C23 | SaaStr: 20+ agents, 3 humans, 8 months, ~60k emails, $4.8M pipeline, $2.4M closed-won; 15–20 h/week oversight each for two leaders; agents over-promised | S19 | 2026-02-10 | T3 | 1 company | Stated | Med |
| C24 | Review every message for first 30 days; campaigns capped 800–1,000 contacts; broader targeting halved replies | S20 | 2026-03-28 | T3 | 1 company | Stated | High (review rule, w/ S21, S4) |
| C25 | 77% of 96 AI lead-gen users can't confirm ROI; fully autonomous use never above 20% (data enrichment exactly 20%); small tech-forward sample | S21 | 2026 | T3 (agency) | 96 / 120 | Stated | Med |
| C26 | AI vs human emails: 0.7% vs 1.1% meetings; 8% vs 3% spam-flagged | S22 | 2026-04-26 | T4 (data unreleased) | 100k claimed | Stated | Low |
| C27 | Approval rules should follow error consequences | S23 | 2026-11-10 | T2 opinion | none | Stated | Low-Med |
| C28 | Gmail <0.1%, never 0.3%; bulk ~5k/day; SPF/DKIM/DMARC; one-click; rejections from Nov 2025 | S24 | current | T1 | rule | Stated | High |
| C29 | LinkedIn bans bots, automated access, scraping, auto contact adds, automated messages | S25 (mirror) | 2026-03-24 | T3 mirror of T1 | – | Stated | Med |
| C30 | Sonnet 5.5 $2/$10 per M tokens; Haiku 5.5 $0.10/$0.50 (≤100k); web search $10/1k; batch −50%; cache reads 0.05–0.1x | S26 | 2026-11-30 | T1 | price list | Stated | High |
| C31 | Estimate ~$0.5–1.5 per account; ~$0.3–0.6 per meeting kit (excl. data vendors) | L (from C30) | 2026-11-30 | – | arithmetic | Inferred | Low |
| C32 | Layered guardrails; tool risk rating (write/reversible/money); human hand-off on retry limits or high risk; prototype on strongest model | S4 | 2025 | T2 | guidance | Stated | Med |
| C34 | Start single-threaded, compress history; Claude Code sub-agents answer rather than write | S3 | 2025-06-12 | T2 | guidance | Stated | Med-High |

## Exploration
Field moving away from one named sub-agent per job (11x 2025 → Apollo dropped it 2026; Cognition single-writer). Human attention is the scarce resource → batch approval, evidence card beside each draft, one-click approve/edit/reject with reason feeding Learn. Volume is a liability pre-PMF. Vendor metrics slippery (11x "2%" ≈ 0.7%) → always show denominators.

## Surprises
Anthropic built the 15x system yet warns most tasks don't justify it; multi-agent −70% on sequential tasks (outbound is sequential); 77% can't show AI lead-gen ROI.

## What would change our strategy
Single agent matches parallel workers on our evals → drop multi-agent. Review <30s/draft → raise volume; >2 min → cut accounts/day. LinkedIn sanctioned messaging API → revisit. Spam complaints near 0.1% → pause and narrow.

## Unanswered / weak
No source links workflow-vs-agent to meetings booked; no Artisan/Regie/Amplemarket eng posts; GDPR/PECR/CASL not researched here (see AG-6); LinkedIn terms via mirror; vendor/verification pricing not checked; research-agent citation error rates not benchmarked here (see AG-5 C18–C19); S9 abstract only.
