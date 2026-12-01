# AG-22 ICP rubric (10/10) and scaling to tens of thousands of accounts
> Serves: R1, R2, R28, R35 · Run: 2026-12-01 · Calls: 40/40 (+1 blocked) · Metric note: sources define success differently (Ebsta LTV/churn/expansion; LinkedIn renewal bookings ÷ target; 6sense share with a preferred vendor; Lusha job changes ÷ population) — compare only within a source.

## Conclusions
1. **ICP fit predicts value, but the evidence is vendor-only.** High-fit accounts reported 5.1x LTV, ~2x lower churn, ~4x expansion (Fullcast/Ebsta, no n or method) [C1]. Ebsta (655K opportunities): top performers 24% more likely to drop non-ICP deals early — correlation [C2]. No peer-reviewed study links ICP fit to win rate. Low–Med.
2. **Build the ICP from durable value, not win rate or intent spikes.** Forrester: chasing buying signals can give good win rates with lasting churn; typical ICPs don't weigh factors [C3]. Negative criteria should come from churned/poor-fit customers as well as losses. Med; the rule is L.
3. **Count verified criteria and let the founder edit them.** People abandon algorithms after seeing errors but keep using them, and forecast better, when allowed small adjustments (3 experiments) [C4]. Sellers give humans more benefit of the doubt; AI needs accuracy plus explanation [C5]. LinkedIn's explained account ranker: +8.08% renewal growth, 6-month A/B, ~9k accounts — control saw no scores, so explanation's effect isn't isolated [C6]. Med–High for "explain + allow override"; "a count beats a calibrated model" not shown (L).
4. **Timing criteria are necessary but cover a minority.** Forrester: 15–30% of buyers in market per year in one category; 95:5 is a heuristic [C7]. 6sense: 94% of buying groups rank a preferred vendor before first contact; it wins ~77–80% (n=4,000+) [C8]. So timing and incumbency are 2 of the 10; the fit-only universe becomes a watch list. Med.
5. **Third-party intent data is not a criterion.** >85% of users report some benefit; gap widest for sales; finding the decision-maker inside a surging account is hard [C9]; no accuracy figures published. Count only dated public facts. Med; rule L.
6. **Data decay: measured, not folklore.** "~30%/year" has no primary study (Lusha). Lusha measured 12.25% of US VP/C-suite sales leaders (backward-looking population; figures are floors) changing jobs in 12 months, 25.67% in 24 (n≈140k, Sept 2026, not a fixed cohort) [C10]. Radius (2016, n=10k): 7.5% of key contact fields invalid in 3 months [C11]. Rule: verify email at send; re-check role if >6 months old. Med; windows L.
7. **Free primary sources can supply most of the universe.** Companies House 600 requests/5 min [C12]; Greenhouse job-board GET unauthenticated [C13]; GitHub 5,000/h with token, 60 without [C14]; EDGAR in AG-2. Paid optional: PDL Pro from $98/mo ~350 credits [C15]; Apollo Basic $49/seat/mo annual, 30k credits/yr (third-party) [C16], API Custom plans only [C17]; Crunchbase API Enterprise-only, median $20k/yr (Vendr n=70) [C18]. High that limits exist; Med on third-party prices.
8. **Compliance.** EDPB Guidelines 1/2024 v2: documented three-step test before processing; commercial interest can be legitimate (KNLTB C-621/22); public availability is one factor only; after an objection to direct marketing there is no override (Art. 21(2)–(3), fn 102) (corrected by audit) [C19]. LinkedIn resolved its suit against Proxycurl (scraping, fraud, trademark) [C20]. Rule: no LinkedIn-derived data vendors; an LIA record per campaign; objection → suppression + deletion. AG-2 C33–C37 covers CAN-SPAM, CCPA, PECR. High.
9. **Prioritising under the send cap (L).** 30/day ÷ (~4 emails × 1–2 contacts) ≈ 5 new accounts/day (~100–110/month); a 20k list ≈ 15 years of sending. Deep research only on the active queue (~2–4 weeks of sends). Re-rank daily: gates → criteria met → fresh trigger → newest evidence.

## Claims table
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | High-ICP-fit: 5.1x LTV, ~2x lower churn, ~4x expansion; 23% of accounts truly fit | S4 | 2025-10-02 | T2 vendor | not stated | Stated | Low–Med |
| C2 | Top performers 24% more likely to drop non-ICP deals early | S5 | 2025-03 | T2 vendor | 655K opps; 2,000+ survey | Stated | Med |
| C3 | ICPs lack factor weights; chasing signals → wins + churn; start from customer insight | S3 | 2023-03-14 | T2 analyst | opinion | Stated | Med |
| C4 | People use imperfect algorithms they can slightly modify; better forecasts and satisfaction | S7 | 2018 | T1 | 3 experiments | Stated | High (widely replicated; one source read) |
| C5 | Sellers trust human recs more; AI needs accuracy + explanation | S9 | 2026-01 | T1 conf. abstract | n not given | Stated | Med |
| C6 | Explained account ranking +8.08% renewal growth (A/B ~4.5k/arm, 6 mo); ~85% of reps viewed it | S8 | 2023-08 | T1 company authors | ~9k accounts | Stated | Med |
| C7 | 15–30% of B2B martech buyers in market per year; 95:5 a heuristic | S21 | 2025-05-12 | T2 analyst | one category | Stated | Med |
| C8 | 94% of buying groups rank a preferred vendor before contact; it wins ~77–80% | S20 | 2025-11-12 | T2 vendor | 4,000+ | Stated | Med |
| C9 | >85% of intent users report benefit; gap largest for sales | S19 | 2023-10-26 | T2 analyst | n not given | Stated | Med |
| C10 | US VP/C-suite sales leaders job change 12.25%/12 mo, 25.67%/24 mo; 30%/yr unsourced | S1 | 2026-09-12 | T2 vendor | ~140k | Stated | Med |
| C11 | 7.5% of contact records invalid in 3 months | S2 | 2016 | T2 vendor | 10,000 | Stated | Med (old) |
| C12 | Companies House API: 600 requests / 5 min | S15 | checked 2026-12-01 | T1 | policy | Stated | High* |
| C13 | Greenhouse job-board GET unauthenticated; may be rate-limited | S16 | checked 2026-12-01 | T1 | policy | Stated | High* |
| C14 | GitHub REST: 5,000/h authenticated, 60/h not | S17 | checked 2026-12-01 | T1 | policy | Stated | High* |
| C15 | PDL: free 100 credits/mo (contact data hidden); Pro from $98/mo ~350 credits | S10 | checked 2026-12-01 | T1 price page | price | Stated | High* |
| C16 | Apollo Basic $49 annual / $65 monthly per seat; 30k credits/yr; Professional $79 annual (third-party; official page lists no prices, checked 2026-12-01) | S12 | checked 2026-11-14 | T3 | price | Stated | Med |
| C17 | Apollo API on Custom plans; credits expire each cycle | S11 | checked 2026-12-01 | T1 | policy | Stated | Med (vague page) |
| C18 | Crunchbase API Enterprise-only; median spend $20k/yr | S13 | 2026-02 | T2 | 70 purchases | Stated | Med |
| C19 | EDPB LI v2: documented 3-step test; commercial interest can be legitimate; public data not automatically fair; objection to direct marketing → no override (Art. 21(2)–(3); EDPB v2.0 adopted 10 Nov 2026, fn 102) | S18 | 2026-11 | T1 regulator | — | Stated | High* |
| C20 | LinkedIn resolved its suit against Proxycurl; Proxycurl shut down 4 Jul 2025 to comply with the settlement (Nubela post) | S14 | 2025-07-28 | T1 party statement | case | Stated | High* |
| C21 | Previous champions raise win rates (headline only, page not read) | S22 | undated | T2 vendor | unknown | Stated | Low |
| C22 | ICP guidance ~30 closed-won deals to trust patterns (inconsistent, 100+ elsewhere) | S6 | 2026-05-26 | T4 | none | Stated | Low |

## Exploration
- The send cap changes what "scale" means: the bottleneck is keeping ~100 accounts/month freshly researched, not finding 20k. Count cost per sent account (L).
- LinkedIn's help page refused our fetch via robots.txt — another reason the LinkedIn step stays manual.
- "No entrenched preferred vendor" helps new-category founders, where most accounts have no incumbent (L, C8).

## Surprises
The "~30%/year decay" stat appears to be folklore [C10]. ICP "benchmark" pages contain no measured data [C22].

## What would change our strategy
A large disclosed study showing calibrated black-box scores beat transparent counts in founder-led outbound; our own outcome data after ~30 qualified meetings per stage; an EU ruling against cold B2B email under legitimate interest.

## Unanswered / weak
No independent T1 evidence on ICP fit vs win rate/ACV; Winning by Design, OpenView, Pavilion methods not read; no stage-specific ICP evidence (stage table is L built on AG-1); cost per researched account unmeasured (formula given); not checked: Clay pricing, OpenCorporates, Common Crawl, app-store/review-site terms, dedupe benchmarks, UserGems data, EDPB §4.4 full text.
