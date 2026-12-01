> Audit note (D67): the 48h/14-day forecast is model output from judgment priors (C30), not a measurement. 749 sends/arm needed per A/B arm exceeds 48h volume 4–7x (C25).
# Metrics + forecast (AG-5)
> Serves: R5, R6, R22 · Run: 2026-11-30 · Claim IDs refer to FINDINGS (AG-5)

## Metric tree (north star: qualified meetings → deals closed)
```
Deals closed (won $)                       ← win rate ~21% all opps (C6, Low)
└─ Opportunities                           ← meeting→opp 25–55% (C6, Low)
   └─ Qualified meetings HELD              ← show rate 60–80% for outbound (C6, Low)
      └─ Meetings BOOKED (hackathon metric)
         ├─ Email: delivered contacts × positive-reply rate × reply→booked
         │    ├─ Delivered = sent − bounces (guardrail bounce ≤1%) (C24)
         │    ├─ Human reply rate (unique human replies ÷ delivered; excl. auto) (C3, C4)
         │    └─ Positive reply rate 0.5–1.5% avg, 1.5–3% good (C6, Low)
         ├─ LinkedIn (manual): requests × accept (~28.5% avg) × reply × booked (C6, Low)
         └─ Warm intros / network: asks × intro rate × booked (no benchmark; measure)
Leading quality metrics (fast, per draft): founder approve-without-edit %, reject % by failure mode,
  citation-verified %, judge–founder κ (C15, C16, C19)
Guardrails: bounce ≤1%, spam complaints <0.1% (never 0.3%), unsubscribes, opt-out SLA ≤10 business days (C26, C27)
```
Always name the denominator. Benchmarks differ ~8x by definition (C4).

## Targets with ranges

| Metric | Floor | Target | Stretch | Basis |
|---|---|---|---|---|
| Accounts researched (48h) | 50 | 75 | 100 | brief |
| Contacts with verified evidence card | 75 | 150 | 250 | 1–3/account, L |
| Citation-verified evidence cards | 95% | 99% | 100% | C19 |
| Founder approve-without-edit (by end of 48h) | 40% | 60% | 75% | L |
| Human reply rate (delivered) | 2% | 5% | 10%+ | C1 (avg 3.4%, top-10% ≥10.7%), C3 |
| Positive reply rate (delivered) | 0.5% | 1.5% | 3% | C6 (Low) |
| Meetings booked, 48h, cold only | 0 | 1 | 3 | C30 (90% interval 0–3) |
| Meetings booked, 14-day full sequence, cold only | 1 | 2 | 6 | C30 |
| Meetings booked, 48h, incl. warm intros | 1 | 3 | 5+ | L; depends on network size |
| Held / booked | 60% | 75% | 85% | C6 (Low) |
| Bounce rate | — | ≤1% | — | C24 |
| Spam complaint rate | — | <0.1% | — | C27 |

## Forecast model (Monte Carlo, 200k runs; reproducible math, judgment priors = L)
- Accounts ~ U{50..100}. Contacts/account ∈ {1,2,3} with p = .3/.5/.2. Deliverable-email reach ~ U(0.7, 0.9).
- Meetings per delivered contact over a full sequence ~ Beta(1.5, 120): median 1.0%, 90% interval 0.14–3.2%. This spans Gong's average of 0.29% to top tier (C5, C6).
- Share of eventual meetings booked within 48h ~ U(0.3, 0.6). Follow-ups produce 42% of replies (C2) and mostly fall outside 48h, and only warmed inboxes can send (C24).
- LinkedIn (manual): 1–2 requests per account; meeting/request 0.2–1% × 48h capture 0.2–0.5.
- Outcome = Poisson(expected meetings).

**Results (cold only, 48h):** median 1; mean 0.87; P(0) = 49%; P(≥1) = 51%; P(≥3) = 8.5%; P(≥5) = 1.4%; P(≥10) ≈ 0.
**Full ~14-day sequence:** median 2; 5–95% interval 0–6; mean 2.1.

**Assumption A2 verdict** (interpreted as "50–100 researched accounts in 48h yields a winning meeting count"): **not supported for cold-only.** To make it plausible:
- (a) add warm-intro and network channels, tracked separately;
- (b) choose micro-segments with founder/small-company personas, who reply ~2–3x more than 10k+ companies (C3);
- (c) send step 1 in hour 0–6 so the 48h window captures reply latency;
- (d) count "booked" at calendar acceptance.

Update the forecast live: replace the Beta prior with the posterior after each 25 delivered contacts.
