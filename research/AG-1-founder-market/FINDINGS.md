# AG-1 Founder & market — PMF via outbound, ICP onboarding, stage playbooks, Lane segments, dashboard's own market
> Serves: R1, R7, R15, R28 · Run: 2026-11-30 · Saved by orchestrator from agent text return

Metric note: north star = qualified meetings + deals. Instantly = replies ÷ emails sent; Gong = emails per meeting; Bridge Group = Stage-0 meetings held per SDR/month; Gartner/Salesforce = stated preferences. None measures meetings per targeted account → the dashboard should track that + commitment rate per meeting (L). Search budget ran out after 31 calls; outsourced-SDR counter-search not run. Named companies appear only as public facts about their own products.

## Conclusions
1. Pre-PMF outbound = discovery, not pipeline: Mom Test past-behaviour questions every meeting (C3); end every meeting with a commitment ask — time, intro, or cash (C4); KPI = commitment rate per meeting held, beside meetings booked; Sean Ellis survey only at ~40+ active users (C1). (C1, C3, C4, L)
2. The 40% test is a lagging directional signal, not a gate (~100 startups, method undisclosed, threshold "somewhat arbitrary", relies on predicted feelings). (C1, C2) Med
3. Founders keep the conversations; the dashboard does research, drafting, prep, logging. Hiring sales before repeatability fails (C5–C7); a fully outsourced AI SDR showed alleged high churn (disputed; company reports 79% retention) (C13). A7/A10 supported only in founder-in-the-loop form. Med
4. Demand for prospecting help exists among sellers (48% lack bandwidth, 55% use AI for prospecting, C11) but founder demand is unmeasured → validate with INTERVIEW_GUIDE.md. Med sellers / Low founders
5. Buyers want a human to validate: 69% want a rep to validate AI info; 67% prefer rep-free buying (same Gartner survey, C8, C9) → the dashboard's job is a well-prepped 15-minute validation meeting. Med
6. Cold email: first email <~80–100 words, no pitch; 4–7 total touches 3–4 days apart = 3–4 emails (AG-2 C5–C8) + LinkedIn/other touches (cadence reconciled with AG-2, AG-3); most replies from step 1; baselines ~3.4% replies/email (C14), ~344 emails/meeting (C15); top performers 4–8x. Direction High, size Med
7. Stage playbook: pre-seed founder-to-founder small batches + problem interviews, mix warm + cold (warm gives politer, less useful feedback, C5); seed: once 4 of 5 deals follow the same stages, write the playbook + add signals (C5); Series A: hire sales when the founder is the bottleneck and can state ICP, objections, win pattern (C6, C7). Startup targets: one founder/CTO decides (L). Enterprise: buying groups 5–16 across ≤4 functions; group-level messaging (individual tailoring −59% consensus, C10). Med
8. ICP onboarding outputs testable hypotheses: inputs = site/docs, 3–5 best and worst conversations/customers, lost deals, founder's guesses; output = 3–7 segment hypotheses each with triggers, budget owner, urgency claim, falsifiable metric (commitment rate). Timing signals: funding, persona exec hires, stack changes, pricing-page visits — lift evidence weak (C16, Low). Mostly L
9. Lane segment ranking for hackathon meetings (judgment on C17–C28; see LANE_PRIVATE.md): H2 → H1 → H4 → H6 (agent startups, not spend platforms) → H5 (no evidence) → H3 → H7.
10. Legal/platform floor: CAN-SPAM covers B2B (postal address, opt-out ≤10 business days, up to $53,088/email, C29); UK PECR companies OK, sole traders need consent, UK GDPR applies to named employees (C30); Gmail/Yahoo SPF/DKIM/DMARC, complaints <0.3%, one-click at bulk (C31); LinkedIn automation ban (C32, Low — inferred from page title; confirmed elsewhere: AG-3 C14, T1) → manual sends; never claim customers you don't have (C13).

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Ellis benchmark ~100 startups; <40% "very disappointed" almost always struggled; ~40 responses directionally useful | S1, S2 | Sep 2024; Aug 2019 | T3 | ~100, method undisclosed | Stated | Med |
| C2 | Threshold later called somewhat arbitrary; survey relies on predicted feelings | S2 | Aug 2019 | T3 | anecdotal | Stated | Med |
| C3 | Mom Test: customer's life, specific past events, listen more | S3 | Oct 2024 (book 2013) | T3 | n/a | Stated | Med |
| C4 | Good meeting ends in commitment (time, reputation/intros, cash) | S3 | Oct 2024 | T3 | n/a | Stated | Med |
| C5 | Early calls = discovery; founders hire sales too early; warm intros give politer feedback; emails <100 words; codify once 4 of 5 deals match | S5 | c. Feb 2025 | T3 | anecdotes | Stated | Med |
| C6 | Founder-led sales typically 1–2 years; hire when ICP/objections/win pattern are known | S6 | Mar 2026 | T3 | none | Stated | Med |
| C7 | Enterprise founders close first deals; hire when bottlenecked | S7 | Jan 2025 | T3 | none | Stated | Med |
| C8 | 67% of B2B buyers prefer rep-free; 45% used AI in a recent purchase | S8 | Mar 2026 | T1 | 646 | Stated | Med |
| C9 | 69% validate AI insights with reps; 51% vs 49% trust GenAI vs reps to mislead | S9 | fielded Aug–Sep 2025 (released May 2026) | T1 | 645 (same Gartner survey family as C8; release reports n=645 vs 646) | Stated | Med |
| C10 | Buying groups 5–16 people, ≤4 functions; group messaging +20% consensus, individual −59% | S10 | May 2025 | T1 | 632 | Stated | Med |
| C11 | 48% of sellers lack bandwidth for cold outreach; 55% use AI for prospecting; 40% of time selling | S11 | Feb 2026 | T2 | 4,050 | Stated | Med |
| C12 | SDR ramp 3.0 months, tenure 1.9 yrs; 60% hit quota; median quota 10 Stage-0 held/month | S12 | Feb 2025 | T2 | 351 cos | Stated | Med |
| C13 | 11x: ex-employee claimed 70–80% churn (company: 79% retention); 3-month break clauses; leads degraded after ~1 month; listed non-customer logos | S13 | Mar 2025 | T3 press | ~24 sources | Stated | Med |
| C14 | Avg reply 3.43%, top quartile 5.5%+, top decile ≥10.7% (tier table; summary says >10%); 58% of replies from step 1; 4–7 touches 3–4 days apart; elite first emails <80 words | S14 | Jan 1–Dec 18 2025 | T2 | not disclosed ("billions") | Stated | Med (direction High w/ C15) |
| C15 | ~344 emails per meeting; top 10% book 8.1x; pitching −57% replies; 3–4 sentences ≤100 words | S15 | Jul 2025 | T2 | 25–28M | Stated | Med |
| C16 | Signals: funding, persona exec hires, stack change, pricing-page visits; "stacked 5–10x" unsourced | S16 | Apr 2026 | T4 | none | Stated | Low |
| C17 | McKinsey: agentic commerce up to $1T US, $3–5T global by 2030 | S17 | Oct 2025 | T2 via press | model | Stated | Med |
| C18 | 58% would consider AI-assistant ordering; 6% tried | S18 | May 2026 | T3 | n/a | Stated | Low–Med |
| C19 | 30% fully trust AI to buy; OpenAI reportedly scaled back in-chat checkout | S19 | 2026 | T2/T3 | n/a | Stated (2nd-hand) | Med |
| C20 | ~3/4 of US/UK/CA online adults uncomfortable with autonomous agent payment; routine low-cost buys only | S20 | Jun 2026 | T1/T2 | n/a | Stated | Med (C18/C19 measure different things; C18 T3) |
| C21 | 175+ issuers in 45 markets in Visa Intelligent Commerce; Agentic Ready 140+ acceptance participants | S21 | 2026-11-17 | T1 | counts | Stated | Med |
| C22 | Ramp Agent Cards (early access): tokenized, single-use, merchant-locked, capped, via API/MCP | S22 | Apr 2026 | T1 | – | Stated | Med |
| C23 | Mercury AI agent cards with audit controls; agent rail for purchases <$2,000 | S23 | Aug 2026 | T3 | – | Stated | Med |
| C24 | Stripe Shared Payment Tokens + Agentic Commerce Protocol; product feeds + embeddable checkout planned | S24 | Oct 2025 | T1 | – | Stated | Med |
| C25 | Shopify: millions of merchants sellable to ChatGPT users; thousands in Copilot | S25 | Mar 2026 | T1 | – | Stated | Med |
| C26 | 112 agent-payment startups; 81/94 founded 2025–26; 41/44 of 2026 cohort unfunded; $115M raised 2026 YTD (~70% in two rounds) | S26 | Oct 2026 | T2 | 112 | Stated | Med |
| C27 | x402 volume fell 93% in 2026 after late-2025 spike | S27 | Sep 2026 | T3 | rail data | Stated (summary) | Med |
| C28 | 21–23k public MCP servers, 70% B2B; 67M local MCP downloads Apr 2026; no MCP revenue data | S28 | Jun 2026 | T2/T3 | ~100 surveyed | Stated | Med |
| C29 | CAN-SPAM: B2B covered; headers, subject, ad disclosure, postal address, opt-out ≤10 business days; up to $53,088 | S29 | current | T1 | – | Stated | High |
| C30 | UK PECR corporate vs sole trader; identify + opt-out; GDPR applies to named employees | S30 | current | T1 | – | Stated | High |
| C31 | Gmail/Yahoo ~5k+/day: SPF, DKIM, DMARC alignment, one-click, complaints <0.3% (aim 0.1%) | S31 | 2024 rules | T2 | – | Stated | Med |
| C32 | LinkedIn prohibited software/extensions policy | S32 | current | T1 | – | Inferred from title | Low |
| C33 | Ramp launched procurement AI agents | S33 | May 2026 | T3 | – | Title only | Low |
| C34 | A major corporate travel manager adding agentic commerce | S34 | 2026 | T3 | – | Title only | Low |
| C35 | Card-issuing platforms market agentic/MCP issuing products | S35 | 2026 | T1 | – | Title only | Low |
| C36 | A corporate-travel AI agent startup raised $1.5M pre-seed | S36 | 2025–26 | T3 | – | Title only | Low |

## Exploration
Startup buyers crowded and mostly unfunded (C26, C27) → count "design partner signed" as a win; check prospect funding. Incumbents already ship scoped agent credentials (C21–C24) → onboarding should flag wedge overlap with incumbents. Enterprise personalization paradox (C10) → >3 stakeholders = one shared account narrative. Buyers flooded with AI outreach (C11) → visible founder authorship differentiates.

## Surprises
OpenAI reportedly pulled back in-chat checkout despite $T forecasts. Only 60% of human SDRs hit quota. Buyers distrust GenAI and reps almost equally (51% vs 49%).

## What would change our strategy
Founder interviews show demand for full hand-off → revive "outsource selling". Issuers run fast startup pilots → raise H3. Signals proven to lift meetings → invest in signal engine. Q4 2026 consumer agent checkout accelerates → H1 above H2.

## Unanswered / weak
Outsourced SDR agencies at seed (counter-search not run); founder demand unmeasured; H5 no evidence; reachable counts only for H2/H3; budget owner per segment = judgment; no T1/T2 on ICP onboarding or signal windows.

## Founder outbound frameworks — evidence quality (stand-in for Alicia's 3 starter articles, not seen)
1 The Mom Test (C3, C4): anecdote-based, strong practitioner consensus — Med. 2 Sean Ellis PMF survey (C1, C2): ~100-startup benchmark, arbitrary threshold — Low–Med. 3 Founder-led sales / Do Things That Don't Scale (C5–C7): survivorship-biased but consistent — Med. 4 Customer Development (Blank): not verified this run — Med (L). 5 Predictable Revenue (Ross): one company post-PMF, poor pre-PMF fit — Low (L).
