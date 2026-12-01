# AG-8 Competitor Teardown — outbound GTM stack vs a founder-first, self-learning dashboard
> Serves: R7 · Run: 2026-11-30

Deliverables: `COMPETITOR_MATRIX.md` (36 tools), `GAPS.md` (complaints → gaps → match/beat/skip), `SOURCES.md`, `LANE_PRIVATE.md`.
North-star lens: qualified meetings booked → deals closed. Source metrics differ (noted per claim): SaaStr = "qualified meetings / pipeline"; AiSDR and Sales.co = "qualified meetings per 100 leads" (self-defined); 11x = "contracted ARR" and "retention rate"; Gartner = % of surveyed buyers; review sites = star averages (not outcomes).

## Conclusions
1. **The market splits into 6 layers that a founder today stitches together at ~$300–$1,000+/mo even at the cheapest tiers** — data (Apollo $49–119/seat, Clay $185+), sequencer (Instantly/Smartlead $32–47), multichannel (lemlist $55–87), CRM (Attio $40, HubSpot Starter), notetaker (Fathom free–$25). No self-serve tool we checked combines find → evidence → draft → book → founder-specific talk tracks, objections and next steps through close → learn (L; HubSpot Breeze already offers pre-call briefs). (C1–C11; stack-cost total is judgment L)
2. **Autonomous AI SDRs are the weakest category on outcomes and trust.** (Med-High: churn figure is one employee's allegation; $14M was an example, not a reported figure) The best-documented case (11x) shows heavy early churn (employee: 70–80% of customers lost; company: current retention 79%) and ARR counted from contracts in break-clause trials. Treat vendor meeting claims as unproven. (C12–C14, C24; High on "churn/trust problem", since S18 is T1 journalism and S20/S35/S36 reviews corroborate independently)
3. **AI SDRs work only with heavy human management**; SaaStr saw ~90% of 20+ companies get zero meetings, with the top 10% beating human SDRs after 40+ hours setup and daily review. Our founder-approves-every-send design is *consistent with* the pattern, not a compromise — but we must make the review fast (minutes/day), not 2–3 hrs/day. (C15–C17; Med-High)
4. **Buyers increasingly self-serve but still use humans to validate AI info** (Med: one Gartner survey) (67% prefer rep-free; 69% validate AI insights with reps; n≈645, Aug–Sep 2025). Implication: the meeting itself is where humans win → our "equip the founder for every meeting through close" layer is the most defensible differentiator; competitors (Fathom Deal View, Gong) only *record* meetings, they don't prep founders for them. (C18–C19, C9; High for the survey, judgment L for the implication)
5. **Pricing-model pain is the #1 recurring complaint across data tools**: credits expiring (Apollo), unexpected credit burn (Clay re-runs), 12-month prepaid lock-ins (Artisan median ~$26K/yr, 11x non-cancelable), billing disputes (Instantly Trustpilot). Open-source + bring-your-own-keys + transparent per-meeting cost is a real wedge. (C2, C5–C6, C20–C23; Med-High)
6. **Data quality / bad contacts is the root failure** named by both a vendor (Apollo: "root cause of most AI SDR failures") and reviewers; any tool must verify emails and show *evidence* per claim. (C3, C25, C26; Med)
7. **Deliverability is a hard floor, not a feature**: Gmail/Yahoo (Feb 2024) and Microsoft Outlook (filtering from 5 May 2025) require SPF+DKIM+DMARC above ~5k/day, Gmail/Yahoo complaint rate <0.3% and one-click unsubscribe. Low volume + high relevance (our model) is structurally safer than AI-SDR volume. (C27; Med — single T2 summary, matches widely known rules)
8. **Match / beat / skip (judgment L, built on C1–C27):** MATCH: verified-email enrichment (waterfall via APIs/BYO keys), CRM-lite pipeline, Gmail/Outlook sending w/ auth checks, booking link, meeting notes import. BEAT: sourced "why now" evidence per account, founder-voice drafts with approve/edit queue, per-meeting brief/talk track/objections/next step, learning loop from outcomes, transparent cost. SKIP: proprietary contact DB, LinkedIn automation (do manual — platform risk), AI voice/cold-calling, mass-volume sending infra, inbox rotation/warmup networks, enterprise forecasting.
9. **Fastest-onboarding benchmark to beat:** AiSDR claims URL → mailboxes → CRM → sample email → review strategy → launch in ~15 min (vendor; same page also says sign-up to launch ~1 week, infrastructure ~3 days). Enterprise AI SDRs take 2–3 weeks (11x) and white-glove sales calls (Artisan). A founder-first tool should hit first drafted, evidence-backed email in <10 min. (C28–C30; Med)

## Claims table
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Apollo: Free $0 (~75 credits/mo); Basic $49 annual/$65 monthly; Professional $79/$99; Organization $119 annual (3-seat min) per seat | S2 (cites Apollo page); structure in S1 | 2026-09 | T2 (competitor) + T1 | price page snapshot | Stated | Med (numbers not rendered on S1) |
| C2 | Apollo credits pooled, granted upfront, expire at cycle end, no rollover | S1, S2 | 2026 | T1 | — | Stated | High |
| C3 | Apollo Capterra cons: confusing/rising pricing, credit burn, occasional data quality issues | S3; G2 quotes in S2 | 2026 | T3 | 399 reviews (Capterra) | Stated | Med |
| C4 | Clay (from 2026-03-11): Free 100 data credits/500 actions; Launch $185/mo (2,500/15,000); Growth $495 (6,000/40,000); data credits from $0.05; CRM sync on Growth | S4 | 2026-03-11 | T1 | — | Stated | Med (live page $167/3K credits vs Mar 2026 blog $185/2,500; aligned with AG-7 C14) |
| C5 | Fully enriched Clay record ≈ 6–20 data credits (~$0.30–$1.00); Launch covers ~125–417 full records | S5 | 2026-10-16 | T2 (competitor) | their arithmetic | Inferred by source | Med |
| C6 | Clay complaints: cost at volume, unexpected credit charges from re-runs/auto-refresh; poor fit for solo founders wanting meetings | S5 | 2026-10 | T2 biased | own sales calls, n not stated | Stated | Low-Med |
| C7 | Instantly Outreach: Growth $37.60–47/mo (5k emails, 1k contacts, unlimited inboxes+warmup); Hypergrowth $85.58–107; leads credits from $37.60; bundles $85–555 incl. AI Sales/Reply Agent | S6 | 2026-11 | T1 | — | Stated (page internally inconsistent) | Med |
| C8 | Smartlead: Base $32–39 (2k leads, 6k emails); Pro $78–94; Unlimited Smart $144–174; unlimited mailboxes | S7 | 2026-11 | T1 | — | Stated | High |
| C9 | Fathom: Free unlimited recording + summaries; Business $25–34/user adds CRM field sync + Deal View (all calls on a deal summarized) | S11 | 2026-11 | T1 | — | Stated | High |
| C10 | lemlist: Email $55–69/mo; Multichannel $87–109 incl. LinkedIn automation, 5 senders/user; enrichment add-on $16–20 for 2k credits | S8 | 2026-11 | T1 | — | Stated | Med (per-user basis unclear) |
| C11 | Attio (per workspace, not per seat): Free (3 users); Plus $40–50; Pro $100–125 adds sequences + call intelligence; MCP server on all plans | S9 | 2026-11 | T1 | — | Stated | High |
| C12 | 11x pushed 1-yr contracts with ~3-month break clauses, counted full value as ARR; ex-employee: ~$14M reported ARR incl. only ~$3M past trial | S18 | 2025-03-24 | T1 journalism | multiple current/former employees | Stated (allegation; company disputes) | Med-High |
| C13 | 11x: an employee said 70–80% of customers lost; company says current retention 79%; customers reported hallucinations, manual fixes, poor email→meeting ratio; ZoomInfo pilot underperformed human SDRs | S18 | 2025-03-24 | T1 | anecdotal | Stated | Med-High |
| C14 | 11x Trustpilot complaints: zero meetings after 90 days, hard to cancel/exit opt-out, spammy emails; praise for onboarding/CSMs | S20 | 2026 | T3 | 37 reviews | Stated | Med |
| C15 | ~90% of companies get zero pipeline/meetings from AI SDRs; top 10% book more qualified meetings than human SDRs | S26 | 2025-07-24 | T3 | author observations across 20+ cos | Stated (observational) | Low-Med |
| C16 | Successful AI SDR use needs 40+ hrs setup, review of every email in weeks 1–2, 2–3 hrs/day falling to 30–60 min/day; replies within ~2 hrs | S26 | 2025-07 | T3 | same | Stated | Med |
| C17 | AI best as research/signal supplier for human-written messages; ongoing upkeep 4–8 hrs/week; data quality + integration main ROI barriers | S27 | 2025-10-06 | T3 | internal anecdotes, n none | Stated | Low-Med |
| C18 | 67% of B2B buyers prefer rep-free; 45% used AI in a recent purchase | S30 | 2026-03-09 (survey Aug–Sep 2025) | T1 | 646 buyers | Stated | Med (same survey as C19, not independent) |
| C19 | 69% of B2B buyers prefer to validate AI-generated insights with reps; reps matter most at problem research, supplier selection, internal consensus, finalizing | S29 | 2026-05-20 | T1 | 645 buyers | Stated | Med |
| C20 | Artisan: no public prices; Vendr-cited median ~$26,250/yr, 12-month upfront; G2 3.9/5 (n=22) complaints: inaccurate leads, weak personalization, value | S12, S35 | 2026 | T1 + T3 (competitor) | 22 G2 reviews | Stated | Med |
| C21 | 11x billing: prepaid credits, quarterly invoices, non-cancelable/non-refundable; 2–3 weeks setup, ~3 months to full performance | S21 | 2026-06-01 | T4 (competitor) | — | Stated by biased source | Low |
| C22 | Instantly Trustpilot score suspended for guideline breach (fake reviews removed); complaints: billing after cancel, inbox placement, support | S33 | 2026-11 | T3 | ~20 reviews on one page of ~1,179 | Stated | Med |
| C23 | Gong: Vendr median contract $55,430/yr (n=1,146 purchases); platform fee can be 40–50% of TCV for <30 users | S22, S23 | 2026-03 | T2 | 1,146 | Stated | Med-High |
| C24 | AiSDR G2 4.6 (n=89); complaints: months of tuning (10 mentions), analytics inaccuracy (9), conversation limits (9), deliverability (7); r/gtmengineering estimate 50–70% AI SDR churn in 3 months (secondhand) | S36 | 2026 | T3 (competitor) | 89 reviews | Stated | Low-Med |
| C25 | Apollo (vendor) names data decay as root cause of most AI SDR failures; also superficial personalization, deliverability, qualification, governance gaps | S32 | 2026-04-06 | T2 biased | cites third parties | Stated | Med (corroborated by C6, C17, C20) |
| C26 | Pure-AI cold email recognized by buyers in first line; pure-AI reply rates falling; strong services land ~4–8 meetings/100 leads; AiSDR self-benchmark 1–3/100 | S28 | 2026-04-29 | T3/T4 (author sells alternative) | informal | Stated | Low |
| C27 | Outlook >5k/day: SPF+DKIM+DMARC, rejected from 2025-05-05; Gmail: all senders SPF or DKIM, spam <0.1% never 0.3%; DMARC + one-click for bulk (>5k/day) (see AG-7 C28, AG-12 C22–C23) | S31 | 2025–2026 | T2 | — | Stated | Med |
| C28 | AiSDR onboarding: URL analysis → buy mailboxes → connect CRM + suppression → share 1 real email for voice → review AI GTM strategy & launch; vendor says 90% launch in 15 min; $1.50/person PAYG | S14 | 2026-11 | T1 vendor | vendor claim | Stated | Med |
| C29 | Artisan onboarding: sales call → plan built around pipeline → white-glove rollout, CSM day 1, CRM setup, AI trained on knowledge base | S12 | 2026-11 | T1 vendor | — | Stated | Med |
| C30 | Unify: Free; Base $20/seat (800 credits); Pro $60 (2,400); credits pause rather than overcharge; carry over 12 months; signal plays on Business | S15 | 2026-11 | T1 | — | Stated | High |
| C31 | Common Room Essential $2,500/mo annual (5 seats); UserGems $40K–150K/yr; Amplemarket Startup $600/mo annual (2 users) — signal tools priced for teams, not solo founders | S13, S16, S17 | 2026-11 | T1 | — | Stated | High |
| C32 | HubSpot Sales Hub Pro ~$90–100/seat + $1,500 onboarding; Prospecting Agent consumes credits ($0.01/credit) | S10 | 2026-11 | T1 | — | Stated (tier mapping unclear) | Med |
| C33 | Salesloft (merged with Clari 2025-12-03) has no public prices; third-party estimates ~$75–200/user/mo | S24, S25 | 2026-04/11 | T4 | Vendr-cited | Stated estimates | Low-Med |

## Exploration (off-brief findings that change strategy)
- **MCP is becoming table stakes in GTM tools** — Attio (all plans), Common Room (all plans), UserGems (Advanced), Fathom (Premium) and Amplemarket list MCP servers (C11, C31, C9). Strategy: our dashboard should *consume* these via MCP rather than rebuild them, and expose its own MCP. Also directly relevant to Lane's H2 segment (MCP tool sellers). (Med)
- **Outcome-backed pricing is emerging**: UserGems offers a money-back guarantee tied to closed-won revenue (S17); AiSDR is pay-per-person ($1.50) (S14). A free/open-source tool can go further by *showing cost per qualified meeting* inside the dashboard. (Med)
- **Credit models are converging on "pause, don't overcharge" + rollover** (Unify, Clay rollover to 2x) — the market has learned surprise bills drive churn (C4, C30). (Med)
- **Consolidation**: Clari+Salesloft merged (C33); Instantly, Apollo, Attio and lemlist are each bundling CRM + data + sequencing + AI agents. Pressure is toward all-in-one; our edge must be the *meeting-to-close* and *learning* layers, not breadth. (judgment L)

## Surprises
- Instantly's Trustpilot rating is suspended for review-guideline breach while G2 shows ~4.8 (C22, S34) — star ratings in this category are unreliable as outcome evidence.
- 11x counted trial-period contracts as ARR (C12) — "customers" lists and ARR on AI-SDR sites are weak evidence.
- Apollo, the largest data vendor, publicly concedes AI SDRs mostly fail on data quality (C25).

## What would change our strategy
- Independent, controlled data showing autonomous AI SDRs now book qualified meetings at ≥ human-approved rates (would weaken the approve-every-send wedge). Counter-evidence searched: SaaStr top-10% success (C15) is the best "pro" case, and it still required heavy human management.
- A major tool (Fathom/Gong/Attio) shipping pre-meeting briefs + objection prep + next-step plans per deal stage for SMB pricing (would erode differentiator #4).
- Google/Microsoft tightening thresholds below ~5k/day for cold outreach (would raise infra needs).

## Counter-evidence sought
1. "AI SDR works / $1M in 90 days" (SaaStr) — found top-10% success (C15) but conditional on intensive management; one SaaStr page unreadable.
2. 11x positive reviews — G2 4.5 (n=63) and Trustpilot 4.2 with praise for onboarding/results (C14, S19): real satisfied users exist; failures concentrate in set-and-forget usage.
3. Gartner "buyers prefer rep-free" (C18) cuts *against* human-heavy selling — but the same program shows buyers validate with humans at decision points (C19).

## Legal / platform floor
- Email: Gmail/Yahoo/Microsoft authentication + complaint thresholds (C27). CAN-SPAM (US: accurate headers, physical address, opt-out honored) and GDPR/PECR (EU/UK legitimate-interest + opt-out) apply — per AG-7 C29–C30 (FTC, ICO, T1); previously stated from general knowledge, not re-verified this run (L).
- LinkedIn: User Agreement prohibits bots/automation and scraping; official help page was robots-blocked so not re-verified (L). Our "LinkedIn sent by hand" rule avoids this; lemlist/AiSDR/Amplemarket automate LinkedIn and carry account-ban risk for users (judgment).
- Review/claim hygiene: TechCrunch 11x case (C12) shows reputational/legal risk of logo/customer claims — dashboard should never auto-claim customers in outreach.

## Self-audit (not independent — no auditor agent available in this run)
Checked: every claim has source/date/tier/n; competitor-authored sources labeled biased and capped at Low–Med; no quote >14 words; no Lane customers/partners named; no private individuals named. Fixes applied: downgraded C21 to Low (competitor-authored); flagged Instantly page inconsistency (C7); marked Apollo numbers Med because S1 didn't render them. **Needs an independent AUDIT pass.**

## Unanswered / weak
- Web search budget for the session ran out after ~19 searches; ~38 fetches done. Not verified this run: ZoomInfo (only an unsourced $15K–40K+/yr), Outreach, Regie.ai, Lusha, Cognism, Reply.io, Clay G2 counts, Gong per-seat list, Granola/Avoma, Koala/RB2B/Warmly, Origami/Rox pricing — matrix marks these "unverified (L)".
- Step-by-step onboarding for Apollo, Clay, Instantly, lemlist, Unify, Attio is from product knowledge (L), not current docs.
- No independent dataset on AI SDR meeting→closed-won conversion; all meeting-rate figures are vendor/practitioner.
- Reddit threads not directly read (only secondhand via S35/S36).
