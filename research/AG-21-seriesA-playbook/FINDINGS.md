# AG-21 Series A+ GTM playbook — Findings
> Serves: R1, R2, R28, R35 · Run: 2026-12-01 · Saved by lead from the agent report (condensed). Source list in SOURCES.md (S1–S18); the audit checks each claim against its source.

## Conclusions (13)
1. **Series A = scaling a proven motion.** Median revenue at Series A ~$2.8M (2025, up from $2.3M in 2024; SVB data via Carta); job is predictable pipeline from a defined segment, often with first sellers/SDRs. Med
2. **Buying groups are large.** 5–16 people; Gartner: tailoring to individuals cut consensus (−59%), tailoring to the group raised it (+20%) → same narrative to every role. Size: High (Gartner + Forrester, which counts 13 internal + 9 external); tailoring: Med (single survey, n=632)
3. **New business is slower and harder than expansion.** Ebsta: new-business win 19% (report; 18% on Ebsta highlights page) / 91 days; expansion 45% / 52 days. Med (vendor)
4. **SDR benchmarks.** Bridge Group: median **quotas** of 10 meetings held/month and 6 converted to stage 1 — targets, not attainment. Med
5. **Coverage.** Pipeline coverage ≈ 1 / win rate ≈ 5x at ~20% win — arithmetic only; Kellogg argues coverage is not the inverse of win rate (his example ≈2.9x). L; treat 5x as a ceiling to test
6. **Champion moves.** Former champions at new accounts +114% win (vendor, Low–Med).
7. **Intent data is not an ICP criterion** — timing signal only. Med
8. **Channel efficiency.** Partner referral 1.3x vs outbound 1.05x vs organic inbound 1.2x (efficiency = win rate × ACV ÷ cycle; Ebsta, same dataset as C4). Low–Med
9. **Deliverability rules at scale.** Gmail bulk sender ≈5,000/day threshold, subdomains aggregated; complaints <0.1%, never ≥0.3%; one-click unsubscribe honoured within 48h. Outlook.com consumer: >5,000/day must pass SPF+DKIM+DMARC; non-compliant mail rejected from 2025-05-05. Gmail 5,000/day is to personal Gmail, counted per primary domain; bulk status permanent. High* (rule-setters)
10. **LinkedIn ~100 invites/week** is user-observed; LinkedIn publishes no number. Low
11. **Security packet** (SOC 2 Type II + questionnaire, vendor source, Med–Low; DPA = L) expected in mid-market and enterprise deals. Med
12. **ABM tiers** 1:1 / 1:few / 1:many by account value. Med
13. **Qualified-opportunity exit criteria + MEDDPICC-lite** become standard as sellers are added (exit criteria L; MEDDPICC is a definition, S17).

## Claims table (C1–C20)
| C# | Claim | Source | Tier | Conf |
|---|---|---|---|---|
| C1 | Median revenue at Series A ~$2.8M (2025) | S1 | T2 | Med |
| C2 | Buying groups 5–16 people, up to 4 functions; Forrester 13 internal + 9 external | S3, S2 | T2 | High |
| C3 | Individual tailoring −59% consensus; group tailoring +20% | S3 | T2 | Med |
| C4 | New business 19% (18% highlights page) win / 91 days; expansion 45% / 52 days | S4 | T2 vendor | Med |
| C5 | SDR median 10 meetings/month, 6 to stage 1 | S5 | T2 | Med |
| C6 | Coverage ≈ 1/win rate ≈ 5x (arithmetic; S6 argues against) | S6 | T3 | L |
| C7 | Previous champion +114% win | S7 | T2 vendor | Low–Med |
| C8 | Intent data: timing, not fit | S8 | T3 | Med |
| C9 | Partner referral 1.3x, outbound 1.05x, inbound 1.2x efficiency | S9 | T2 | Low–Med |
| C10 | Gmail bulk ≈5,000/day, subdomains aggregated | S10 | High* | High |
| C11 | Complaints <0.1%, never ≥0.3% | S10 | High* | High |
| C12 | Unsubscribe within 48h, one-click | S10 | High* | High |
| C13 | Outlook.com consumer >5,000/day: SPF+DKIM+DMARC, reject from 2025-05-05 | S11 | High* | High |
| C14 | LinkedIn ~100 invites/week (observed; no published number) | S12 | T3 | Low |
| C15 | SOC 2 Type II + questionnaire expected mid-market+ (DPA = L) | S13 | T3 vendor | Med–Low |
| C16 | ABM tiers 1:1 / 1:few / 1:many | S14 | T3 | Med |
| C17 | Multithreading lifts win rate | S15 | T2 vendor | Med |
| C18 | Exit criteria per stage improve forecast | none | — | L |
| C19 | MEDDPICC fields for qualification | S17 | T3 | Med |
| C20 | Trigger ≤90 days, hiring ≤60 days as timing windows | none | — | L |

## Conflict flagged by lead
The agent playbook listed "who approves (founder or account owner)" as customizable. This conflicts with D79/D81/D84: only the workspace **Owner** approves sends and replies. PLAYBOOK §8 corrected; Series A teams may add reviewers who prepare and comment, but only the Owner's approval releases a send.

## Unanswered / weak
Benchmarks are quotas or vendor-run, not observed outcomes — replace with the founder's own data as soon as n allows; buying groups may exceed 3–5 contacts in enterprise (Forrester); 48h unsubscribe and one-click cover subscribed mail, so for cold outbound our rule is a policy choice; Series A-specific reply rates with n; LinkedIn limits are observed, not published.
