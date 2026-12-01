# AG-2 Account finding, sequencing, data tools, scraping law, founder deliverability
> Serves: R3, R4, R10, R23 · Run: 2026-11-30 · Saved by orchestrator from agent text return

North star: qualified meetings booked. Most sources measure reply rate with different definitions; only S13 and S18 measure meetings. Denominators: S14 0.45% (unique replies ÷ sent, agency campaigns); S15 3.43% (all replies ÷ sent); S16 4.5% (replies per recipient over a sequence). Compare effects only within one source.

## Conclusions
1. Find accounts by evidence first: SEC EDGAR Form D (free, no key, ≤10 req/s, declared User-Agent), job posts, docs/changelogs, GitHub, launches, podcasts, speaker lists. Signal lift unproven (~4x replies within 48h of funding, no n) → recency is a learned prior. [C21–C24, L] Low–Med
2. Email 1–2 contacts per account; multi-thread after first reply; write to the group's shared outcome, not per-person tailoring. [C10–C12] Med
3. Target order: at small companies, the senior owner of the problem (founder 0.57% > C-level 0.42% > VP 0.32%; 0–10 employees 0.72% vs 10k+ 0.22%). At 200+ employees (judgment): champion first, economic buyer by meeting 2. [C13, L] Med/Low
4. 3–4 emails (within 4–7 total touches incl. LinkedIn — reconciled with AG-1, AG-3), ≤100 words, no pitch (pitching −57% replies); follow-ups bring 42–59% of replies; step 3 = 35.6% of email meetings; flattens after 4–5. [C5–C9] High for shape (four vendor datasets)
5. Channel order: 3 emails → LinkedIn request referencing them (note: post-accept reply 5.3%→8.2%) → LinkedIn follow-up → call top accounts (calls 33.6% of appointments vs email 50%; agency data) → final email. Warm intro whenever a path exists (conversion unsourced). [C14–C18] Med
6. Data stack $0–100/mo: Apollo free (~900 credits/yr; Basic $49 annual, third-party figure), Hunter free (50/mo; Starter $49 or $34 annual), ZeroBounce (100 free/mo; $39 per 2k). Send only "valid"; separate catch-all; bounces <2%. [C25–C29, C20] Med
7. US scraping: public logged-out scraping generally not CFAA; contract/ToS still bite (hiQ lost on contract + fake accounts: $500k + deletion; Bright Data won because logged out). Rule: no scraping behind login, no fake accounts, LinkedIn by hand only. CFAA point is from the Ninth Circuit preliminary ruling; in the settlement hiQ agreed LinkedIn may establish CFAA liability (not precedent). [C30–C32] Med–High
8. Privacy: CAN-SPAM covers B2B (opt-out ≤10 business days, postal address, up to $53,088/email); CCPA B2B exemption ended 1 Jan 2023; GDPR legitimate interest needs documented 3-step test (EDPB guidance not read directly — Med); CNIL fined KASPR €240k; UK PECR: corporate emails OK, sole traders need consent. Build: suppression list, opt-out in every email, data-source field, 12-month deletion (judgment), Art. 14 notice for EU/UK. [C33–C37, L] High
9. A3 holds at low volume: Gmail 500/day; Workspace 2,000/day (merge 1,500; trial 500 until $100 paid); ≤24h lockout. All senders: SPF or DKIM, PTR, TLS, spam <0.3% (target <0.1%); >5k/day also DMARC + one-click unsubscribe. Custom domain 5.2% vs freemail 2.5%; 20–49/day per inbox best; open tracking off 7.4% vs on 4.4%; new domain 4–6 week ramp. Default: paid Workspace on real domain, DMARC p=none, plain text, ≤30/day; no secondary domain unless >50/day. [C1–C4, C19, C20, L] High rules / Med performance
10. 67% of buyers prefer rep-free buying, 45% used AI → evidence pack doubles as self-serve proof. [C38, C11] L (judgment)

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Gmail 500/day, 500 recipients/msg | S3 | 2026-11 | T1 | policy | S | High |
| C2 | Workspace 2,000/day; merge 1,500; trial 500 until $100 (≤75d); rolling 24h; ≤24h lockout | S2 | 2026-11 | T1 | policy | S | High |
| C3 | Limits can change without notice | S2 | 2026-11 | T1 | policy | S | High |
| C4 | All senders SPF or DKIM, PTR, TLS, spam <0.3% (target 0.1%); >5k/day DMARC, alignment, one-click unsub | S1 | 2026-11 | T1 | policy | S | High |
| C5 | Reply by step 1.18/0.73/0.56/0.49/0.37/0.35/0.33%; median 3 emails | S17 | undated | T2 | 850M+ emails | S | Med |
| C6 | Step 1 = 41.4% of replies; step 3 = 35.6% of email meetings; 3–5 steps | S13 | 2025 | T2 | 7.53M emails | S | Med |
| C7 | Step 1 = 58% of replies; 4–7 touches; avg 3.43% | S15 | 2026-01 | T2 | billions, 2025 | S | Med |
| C8 | 3 msgs vs 1: 6.8% vs 3.3%; 3+ follow-ups lower | S16 | 2025 | T2 | 31M | S | Med |
| C9 | ≤100 words; pitching −57%; 344 emails per meeting | S18 | 2025-07 | T2 | 28M+ | S | Med |
| C10 | Buying group 5–16 people, ≤4 functions; consensus → 2.5x high-quality deal | S11 | 2025-05 | T1 | 632 | S | Med |
| C11 | Group content +20% consensus; individual content −59%; relevance 3x | S11 | 2025-05 | T1 | 632 | S | Med |
| C12 | 1–2 contacts/company 5.1% vs 3+ 3.5% | S16 | 2025 | T2 | 31M | S | Med |
| C13 | Reply by seniority and company size (above); overall 0.45% | S14 | 2025 | T2 | 7.53M / 34,393 replies | S | Med |
| C14 | LinkedIn ~7%+; connected 12.2% | S13 | 2025 | T2 | 112k sequences | S | Med |
| C15 | Note: accept 27.6→25.3%, reply 5.3→8.2% | S13 | 2025 | T2 | 112k | S | Med |
| C16 | Calls 18.6% connect, 33.6% of appointments | S13 | 2025 | T2 | 46k calls | S | Med |
| C17 | 50.5% prefer LinkedIn vs 25% email; 69% say it bothers them when AI was used to write an email | S16 | 2025 | T2 survey | undisclosed | S | Low |
| C18 | Warm intro 40–70% vs cold 0.5–2% to meeting | S26 | undated | T3/T4 | none | S | Low |
| C19 | Custom domain 5.2% vs freemail 2.5%; Workspace 5.9%; 20–49/day best; tracking off 7.4% vs 4.4%; bounce 3.6% | S16 | 2025 | T2 | 31M | S (correlational) | Med |
| C20 | Ramp 5–10/day over 4–6 weeks; bounce <2% | S15, S16 | 2026 | T2 | – | S | Med (bounce High) |
| C21 | EDGAR API needs no key | S23 | 2026-11 | T1 | – | S | High |
| C22 | EDGAR ≤10 req/s; User-Agent required | S24 | 2026-11 | T1 | – | S | High |
| C23 | Funding signal ~4x replies within 48h | S25 | undated | T3 (conflicted) | none | S | Low |
| C24 | Signal vendor pages give no data | S27 | undated | T4 | – | S | Low |
| C25 | Apollo $49/$79 annual; ~900 free credits/yr | S21 | 2026-10 | T3 | – | S (third party) | Low–Med |
| C26 | Hunter free 50 credits; Starter $49 ($34 annual) | S20 | 2026-11 | T1 | – | S | High |
| C27 | ZeroBounce 100 free/mo; $39 per 2k | S22 | 2026-11 | T1 | – | S | High |
| C28 | Find rate/accuracy: Apollo 68/91, Hunter 58/86, Prospeo 45/93, Findymail 71/96, FullEnrich 87/96 | S19 | 2026-06 | T2 (self-ranked) | 5,000 | S | Med |
| C29 | No live-send test; publisher bias | S19 | 2026-06 | T2 | 5,000 | S | – |
| C30 | hiQ: CFAA likely not violated (9th Cir. preliminary ruling); contract breach; $500k + deletion; settlement says LinkedIn may establish CFAA liability | S4 | 2022-12 | T2 (law-firm summary) | case | S | High |
| C31 | Meta v Bright Data: logged-out visitor not bound by terms | S5 | 2024-01 | T3 (press) | case | S | Med |
| C32 | Van Buren narrowed the CFAA | S28 | 2021 | T1 | case | S (titles only) | Med |
| C33 | CAN-SPAM covers B2B; 10 business days; $53,088 | S9 | 2024-01 | T1 | law | S | High |
| C34 | CCPA B2B exemption ended 2023 | S10 | 2022-09 | T2 (law-firm summary) | law | S | Med–High |
| C35 | EDPB legitimate-interest 3-step test | S7 | 2024-10 | T2 (summary; EDPB PDF unread) | guidance | S | Med–High |
| C36 | CNIL KASPR €240k | S6 | 2024-12 | T1 | decision | S | High |
| C37 | PECR corporate vs sole trader | S8 | 2026-11 | T1 | guidance | S | High |
| C38 | 67% rep-free; 45% used AI | S12 | 2026-03 | T1 | 646 | S | Med |

## Exploration
E1 open tracking off; learn from replies/meetings not opens. E2 evidence pack = self-serve proof link. E3 stagger contacts at one account by days. E4 "call these 5" card. E5 Form D = free funding feed. E6 connection-only profile data off-limits for EU/UK.

## Surprises
~10x benchmark spread from denominators. For meetings, step 3 beat steps 1+2 in one dataset (note: AG-3 audit found the same source's figures put steps 1+2 at 46.4% vs step 3 at 35.6% — treat as contested). Apollo pricing not in page text.

## What would change our strategy
LinkedIn books more meetings per founder-hour than email; live-send bounce >5% on free tools; Google per-domain limits or DMARC quarantine; a ruling binding logged-out visitors to terms.

## Unanswered / weak
Champion vs economic buyer rates; warm-intro conversion; signal meeting lift; LinkedIn invite limits + User Agreement text (blocked); secondary domain + warm-up; MillionVerifier pricing; Apollo pricing third-party.
