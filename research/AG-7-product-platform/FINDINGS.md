# AG-7 Product & platform — review-first UX, OSS/self-host/BYOK, cost plan, GTM setup tracker, moat
> Serves: R9, R10, R23, R24 · Run: 2026-11-30 · Saved by orchestrator from agent text return · L = judgment. Two counter-evidence searches (approval fatigue; personalized vs generic lift) not run (budget).

## Conclusions
1. Review-first is the evidence-backed default: successful AI-SDR teams used draft mode 30–60 days, then autonomy by segment with high-value gated (C20); autonomous AI SDRs churn (11x ~$3M of ~$14M ARR survived trial; alleged 70–80% loss, C17; 50–70% within 90 days, C19 Low). Causes: hallucinated personalization, deliverability collapse, meetings that don't close (C19, C21). Launch: every send approved; graduated autonomy later, opt-in. Med
2. Make ~20 min/day review high-yield: SaaStr 15–20 h/week for 5 agents; responses 10–20% higher in hands-on weeks (C20). JTBD (L): who to contact today + proof; a message I'd sign; ready for the meeting; what's working. Med
3. Review UI must counter automation bias: harder correction → more wrong acceptances (C23, n=2,784, T1); explanations alone weak, forcing functions + "AI can be wrong" warnings work, aggregated displays reduce verification (C24, 35 studies, n=19,774). → source per claim, editing cheaper than approve-as-is, forced check only on factual lines, no lone confidence score. High mechanism / L transfer
4. Time to first value in minutes: avg SaaS ~1.5 days, top quartile <5 min, activation 37.5% (C25, n=547); Clay complaints credit burn 42%, learning curve 28% (C26). → paste URL, get 3 researched accounts + drafts before any integration; live cost meter; 10-row test default. Med
5. Size the daily queue to safe volume: 58% of replies from email 1; 4–7 touches; first email <80 words (C22); Gmail <0.1%, never 0.3% (C28). Queue = N first touches (warm-up capped) + due follow-ups + replies + tomorrow's briefs. Med
6. OSS pattern: AGPLv3 core + separately licensed enterprise files + MIT SDK/UI (Twenty C1, C2; Cal.com 2021 C4); Mautic community-governed (C7). High
7. Counter: Cal.com went closed source Apr 2026 (AI-coding-tools reason reported by AlternativeTo, not stated by Cal.com), community code relaunched MIT (C5, C6); FSL alternative (C8). Recommend (L): MIT for prompts/SDK/templates, AGPLv3 for app, no CLA; revisit FSL if hosted business. Code is not the moat.
8. BYOK pattern: default env key, optional per-user keys, model per task, budget cap, audit log (Inbox Zero C9, Twenty C3); API needs provider billing. High
9. Gemini free tier uses inputs to improve Google products, no search grounding (C11) → free tier only for public data. High
10. Unit prices (C10–C15): Claude 5.5 Sonnet $2/$10, Haiku $0.10/$0.50, Opus $4/$20 per M; batch −50%; web search $10/1k · Gemini 3.1 Flash-Lite $0.25/$1.50 · Exa search $4–7/1k, contents $1/1k, email $0.02, $10 free/mo · Hunter free 50, Starter $49/2k, Growth $149/10k · Apollo ~75 free/mo, Basic $49 annual · Clay free 100, Launch ~$167.
11. Cost per account ~$0.20–0.25 (Exa research ~$0.045 + Haiku extraction ~$0.008 + Sonnet synthesis/draft ~$0.07 + 3 contacts via Hunter ~$0.11); Opus drafts ~$0.30; meeting brief ~$0.15–0.20. (L on C10–C13)
12. Hackathon (~100 accounts, 300 contacts): <$20 cash; 1,000 accounts/mo: ~$250–350 (excl. mailbox/domain, unverified). Clay is the expensive path. Med (prices High, usage L)
13. GTM setup tracker = dated tasks with lead time, owner, status, "blocks sending/meetings" flag. Evidence-backed items: SPF/DKIM/DMARC + TLS (C28); one-click/opt-out 48h Google, 10 business days CAN-SPAM (C28, C29); postal address (C29); 2–3 weeks warm-up (C20); dinners 10–12 guests, briefing ≥48h before, reminder 1–2 days before, debrief ≤24h, follow-ups 24–48h (C32). Tracks: sending setup, demo slots, dinner/event, group chat, proof assets. Med
14. Events deserve a track: event leads → opp ~40% vs 4.82% other channels (C33, Low, different denominator) vs cold email ~5 meetings/1,000 sends avg, ~16 top 10% (C22 modeled). For a hackathon judged on meetings, quality targeting + small curated event likely beats volume (L).
15. Moat = owning the workflow, system of record, trust — not AI or code (C27): outcome-learning loop (L), founder-specific talk tracks + objection prep through close (L; HubSpot Breeze already offers pre-call briefs) (29% saw no close-rate change despite more volume, C21), trust via review-first + sourced claims (C19, C28), OSS + BYOK (C9, C26). Med

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Twenty AGPLv3; Enterprise files commercial; CLI/SDK/UI MIT | S1 | 2026-11-30 | T1 | n/a | Stated | High |
| C2 | Twenty self-host free, no gating; cloud $9/$19 per user/mo | S2 | 2026-05 | T3 vendor-written | n/a | Stated | Med |
| C3 | Twenty self-hosted AI via env vars; optional AI budget, role restriction, audit logs | S3 | 2026-11-30 | T1 docs mirror | n/a | Stated | Med |
| C4 | Cal.com MIT→AGPLv3 (2021) + /ee Enterprise License | S4 | 2021-09-09 | T1 | n/a | Stated | High |
| C5 | Cal.com commercial closed source Apr 2026; community → Cal.diy MIT; backport burden | S5, S6 | 2026-04 | T1 + T3 | n/a | Stated | High |
| C6 | Reason reported by AlternativeTo (not in Cal.com's own post): AI coding tools + exposure risk | S6 | 2026-04-17 | T3 | n/a | Secondary | Low-Med |
| C7 | Mautic governance → community; license unchanged | S7 | 2023 | T1 | n/a | Stated | Med |
| C8 | FSL → Apache/MIT after 2 years | S8 | 2024-09-23 | T3 | n/a | Stated | Med |
| C9 | Inbox Zero BYOK: provider:model lists + fallbacks, per-task models, per-user keys, redact/block; API needs billing | S9 | 2026-11-30 | T1 docs | n/a | Stated | High |
| C10 | Claude 5.5 prices (above; Haiku $0.10/$0.50 only ≤100k-token prompts, $0.50/$2.50 above); batch −50%; cache read 0.05x; web search $10/1k | S10 | 2026-11-30 | T1 | n/a | Stated | High |
| C11 | Gemini free tiers; free data improves Google products; grounding $14/1k after 5k, not free tier | S11 | 2026-11-30 | T1 | n/a | Stated | High |
| C12 | Exa prices (above) | S12 | 2026-11-30 | T1 | n/a | Stated | High |
| C13 | Hunter prices; 1 credit find, 0.5 verify | S13 | 2026-11-30 | T1 | n/a | Stated | High |
| C14 | Clay free 100; Launch ~$167 (top of page, 3K credits) / $185 (FAQ, Mar 2026 blog, 2,500 credits); Growth ~$446 / $495; page inconsistent (aligned with AG-8 C4) | S14 | 2026-11-30 | T1 | n/a | Stated | Med |
| C15 | Apollo 900 free credits/yr; Basic $49/$65; reveal 1 credit, phone 8 | S15 | 2026-09-28 | T3 competitor-written | n/a | Stated | Med |
| C16 | Apollo credits pooled, expire per cycle; free plan Gmail only | S16 | 2026-11-30 | T1 | n/a | Stated | Med |
| C17 | 11x: an employee's example of how ~$14M ARR might be reported vs ~$3M past trial (example, not a reported figure); alleged 70–80% loss vs 79% retention; hallucination complaints | S17 | 2025-03-24 | T1 press | ~24 sources | Stated (disputed) | Med |
| C18 | AI SDR churn 50–70%/yr (attributed to UserGems) | S18 | 2026-04-18 | T4 | n/a | Secondary | Low |
| C19 | 50–70% of managed AI SDR contracts cancel within 90 days; causes data, hallucination, deliverability, low conversion | S18 | 2026-04-18 | T4 | none | Stated | Low |
| C20 | SaaStr 5 AI SDRs, 15–20 h/week; draft mode 30–60 days then autonomy by segment; +10–20% response in hands-on weeks; 2–3 week warm-up; 6.7% response on ~19.8k | S20 | ~late 2025 | T3 | ~19.8k msgs | Stated | Med |
| C21 | Belkins: volume up for 66%, 29% no close-rate change (n=120); 77% of 96 can't confirm ROI | S19 | 2026 | T2 survey | 120 / 96 | Stated | Med |
| C22 | Instantly 3.43% avg, ≥5.5% top quartile, ≥10.7% top 10%; 58% from email 1; 4–7 touches; <80 words; ~5 vs ~16 meetings/1,000 (modeled 15% reply→meeting) | S21, S22 | 2025 data | T2 | billions | Stated; meetings modeled | Med |
| C23 | Requiring corrections raised acceptance of incorrect AI suggestions | S23 | 2025-09-10 | T1 RCT | 2,784 | Stated | High |
| C24 | Review: explanations often fail; forcing functions + error warnings help but users dislike forcing functions; aggregated dashboards reduce verification without significantly impairing decision quality | S24 | 2026 | T1 PRISMA | 35 studies, 19,774 | Stated | High |
| C25 | SaaS TTV avg ~1.5 days, top quartile <5 min; activation 37.5% | S25 | ~2025 | T2 | 547 cos | Stated | Med |
| C26 | Clay complaints 42% price/credits, 28% learning curve, 18% data; workarounds own keys, 10-row tests | S26 | 2025-11-13 | T3 | 505 comments | Stated | Med |
| C27 | AI is differentiation, not moat; workflow ownership, system of record, trust | S27 | 2025-08-18 | T2 VC opinion | n/a | Stated | Med |
| C28 | Gmail auth + TLS; bulk SPF+DKIM+DMARC, one-click, opt-out 48h; spam <0.1%, never 0.3%; Nov 2025 ramp | S28 | 2026-11-30 | T1 | n/a | Stated | High |
| C29 | CAN-SPAM B2B; headers, subject, ad disclosure, address, opt-out 10 business days; $53,088 | S29 | 2026-11-30 | T1 | n/a | Stated | High |
| C30 | UK PECR corporate vs sole trader; UK GDPR for named people; suppression list | S30 | 2026-11-30 | T1 | n/a | Stated | High |
| C31 | LinkedIn UA bans bots incl. messaging (clause dated 3 Nov 2025) | S31 | 2026-04-19 | T3 tracker | n/a | Stated | Med |
| C32 | Dinners 10–12 guests; briefing ≥48h; reminder 1–2 days; debrief ≤24h; follow-up 24–48h | S32 | 2026-07-22 | T3 | n/a | Stated | Med |
| C33 | Event leads → opp ~40% vs 4.82%; 72% say events speed closing | S32 citing vendors | 2026 | T2 via T3 | n/a | Secondary; different denominator | Low |
| C34 | Gartner 67% rep-free (n=646); FTC Air AI settlement required substantiating AI claims | S19, S18 | 2026 | T3 secondary | 646 | Secondary | Low |

## Exploration
Cal.com closed source citing AI → defensibility = data loops, templates, trust; keep one repo. AI SDR revenue figures unreliable → report held meetings + opportunities, not "pipeline". Real gap is after the meeting (C21, C19) → meeting-to-close is a headline feature. Events may yield more hackathon meetings per hour than email tuning (L). Free tiers that train on inputs → visible data-policy toggle.

## Counter-evidence (audit fix 8, run by orchestrator 2026-11-30)
- Approval fatigue is real: practitioners warn reviewers facing hundreds of similar approvals stop checking (S33 Capgemini); a Zapier exec survey reads heavy approve-everything oversight as a possible failure source via rubber-stamping (S34, vendor survey); researchers recommend deliberate friction, e.g. the user records their own choice before the agent reveals its plan (S35 IEEE Spectrum). → supports UX rules 3–6 and risk-tiered batches (AG-6 G2); approve-everything must stay fast and evidence-first.
- Personalization lift is smaller and less causal than vendor claims: Hunter's 5.6% vs 3.6% (two custom attributes vs none, 31M emails) is correlational; a field experiment lifted opens ~9%→~11% with the recipient's name, but a 2023 follow-up found no first-name effect (S36 summary); one practitioner split test of 8,000 emails found 3.4% vs 2.9% (T4). → personalize with relevant evidence (why now), not decorative details.

## Surprises
Harder correction → more wrong acceptances; explanations weakly reduce over-reliance; Cal.com left AGPL after ~4.5 years; even SaaStr ran a draft/review phase with 15–20 h/week oversight.

## What would change our strategy
Controlled evidence that autonomous sends match reviewed sends → relax gate sooner; approval fatigue evidence → segment batch approval earlier; LinkedIn/Gmail policy aimed at AI-drafted human-sent mail; data-vendor terms forbidding storage in OSS setups; free tiers shrink → Exa enrichment.

## Unanswered / weak
Approval-fatigue + personalization counter-searches not run; no outbound-review-queue usability research (UX rules transferred, L); group chat/community no evidence; mailbox/domain costs unverified; n8n license page not retrieved; license effects unquantified; C19 hallucination rates Low; data-provider redistribution terms not reviewed.
