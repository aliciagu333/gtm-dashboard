# AG-3 Writing & persona — Findings (v2, audit fixes applied)
> Serves: R8, R14 · Run: 2026-11-30 · Audit: AUDIT.md (PASS WITH FIXES → 12 fixes applied, see "Audit fixes") · Evidence protocol: STANDARDS §7 · Sources: SOURCES.md (S#)

## Conclusions (draft WRITING_STANDARD rules — priors for the learning loop, not laws)
1. **Default first email: short (~50–100 words)** — a prior from one vendor; Hunter also sees high replies at 181–200 words, so the learning loop tests length per audience. (C1, C27)
2. **Subject: short and specific.** Exact length is contested (1–4 vs 5–7 words). Adding the recipient's name has randomized-trial support. Judge subjects by positive replies, not opens. "Prospect's own words / no selling" = judgment (L). (C2, C3, C29)
3. **Personalize by seniority:** directors+ respond to company-level relevance; non-managers to individual-level relevance (one vendor, 2023). Activity-based hooks help overall; no seniority split known. Small, tight lists reply more (confounded). (C4, C5)
4. **One soft call to action asking about interest, not a meeting, in email 1.** "Offer executives a benchmark/insight" = judgment (L), test it. (C6, C7)
5. **Sequence: ~3 emails, each a new angle, then switch to LinkedIn; cap email at 4.** Follow-ups produce most replies; complaints rise with long sequences (older data). Avoid "never heard back": it raises replies but cuts meetings booked. (C8–C11)
6. **LinkedIn: send an honest, specific note that says plainly why you're connecting, with a clear ask.** Notes don't change acceptance much but raise replies and qualified calls. The founder sends all LinkedIn actions by hand (automation breaks LinkedIn's User Agreement). (C12–C14)
7. **AI-drafted, founder-approved, founder-voiced.** Readers punish messages they know are AI-written, and 69% of decision-makers say AI email bothers them. But a controlled study found AI-written emails performed as well as human experts'. So: every draft is reviewed and edited by the founder, reads like the founder, makes no false claims of personal effort, and AI is never the "sender". (C15–C17, C28, C30)
8. **Never infer personality from text to set tone** (too weak to act on). Setting tone from observable facts (role, seniority, stage, channel, the recipient's own writing) = judgment (L); the selector learns it from replies. (C18, C19, C26)
9. **Deliverability + legal floor:** spam complaints < 0.1% (never ≥ 0.3%); CAN-SPAM applies to B2B (accurate headers, honest subject, postal address, working opt-out honored within 10 business days); one-click unsubscribe is required only for bulk senders' marketing mail. (C20, C21, C31)
10. **Set targets on positive reply rate under our own definition.** Published averages vary ~10x by definition. (C22–C24)
11. **Timing:** weekday mornings in the recipient's time zone are the common default; the measured gap between best and worst windows is small (≈1.5–2.5 pts), so it's a low-priority lever. (C32)
12. **Founder voice learning (Q6):** read sent mail with the narrowest scope, extract style features only (greeting, sign-off, length, punctuation, phrasing patterns), never store message bodies of third parties, keep the profile in private storage, let the founder view/delete it. gmail.readonly is a restricted scope → open-source multi-user hosting needs Google verification + annual security assessment; self-hosted single-user avoids the server-side case (verify in AG-12). (C33, C34)

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Best-performing emails 50–100 words; replies drop sharply past 100 (no per-band rates given) | S1 Gong | 2026-01-29 | T2 | 1M+ executive sales cycles | stated | M |
| C2 | Shorter subjects get more opens; 1–4 words (Gong) vs 5–7 (Saleshandy) vs 5–6 (Hunter) — conflict | S1, S3, S21 | 2026 | T2 | 25–28M (Gong); unstated (Saleshandy) | stated | M direction / L length |
| C3 | Buzzwords and numbers cut opens up to 17.9%; social proof works in body, not subject | S2 Gong | 2025-07 | T2 | 28M+ | stated | M |
| C4 | Company-based personalization tripled replies for directors+; individual-based doubled for non-managers (~+50% directors+); activity-based ~3x overall (no seniority split) | S4 Gong | 2023 | T2 | 30k+ emails | stated | M |
| C5 | Smaller campaigns reply more (<200 prospects 15–20% vs 500–1,000 8%); confounded by targeting; data-window inconsistency in source | S3; S6 | 2026 | T2 | 30.3M | stated; cause inferred | M |
| C6 | Interest CTA is the top cold-email CTA | S5 Gong | 2021-10 | T2 | not stated | stated | M |
| C7 | One soft CTA → 78% more positive replies than hard CTAs; multiple CTAs worst | S3 Saleshandy | 2026 | T2 | not stated for this cut | stated | M |
| C8 | Follow-ups (steps 2–6) produce 58.6% of replies; 3–5 steps is the sweet spot. (Source's "step 3 books more than steps 1+2" contradicts its own numbers: 35.6% vs 46.4% — dropped) | S7 Belkins | 2026-06 | T2 | 7,530,489 | stated | M |
| C9 | Older Belkins edition: 1st email highest per-step reply (8.4%); 4+ emails >3x unsubscribe/spam complaints. Different denominator; primary not re-verified | S8 | 2025 (2024 data) | T2 | 16.5M | stated | L |
| C10 | After 3 silent emails, switch to LinkedIn (7%+ reply). Data from an automation vendor; LinkedIn and email rates not directly comparable | S7 | 2026-06 | T2 | 15M contacts | stated | L |
| C11 | "Never heard back" follow-ups get more replies but 14% fewer meetings booked | S9 Gong | 2021 | T2 | 304,174 | stated | M |
| C12 | Personalized note: acceptance 26.42% vs 26.37%; reply rate +72% (9.36% vs 5.44%); joint Belkins/Expandi data, comparison n unclear | S10 | 2026 | T2 | 20M+ total | stated | M |
| C13 | Honest, openly sales-y note with clear CTA: same acceptance (~30%), +76% qualified calls (marketing leaders at large cos); 2-pt acceptance gap untested | S11 LaGrowthMachine | n.d. | T2 | ~9,000 | stated | M |
| C14 | LinkedIn User Agreement §8.2 prohibits bots/automation to add contacts, send messages, scrape | S12 | current | T1 | – | stated | H |
| C15 | Disclosed AI-written messages → sender rated lazy/insincere; undisclosed → no skepticism (personal, hypothetical messages) | S13 Zhu & Molnar | 2026 | T1 | 1,300+ | stated | M (same team as C16) |
| C16 | Pre-registered: negative effect when AI use disclosed, none when uncertain (preprint; personal/professional scenarios, not sales) | S14 | 2025 | T1 (preprint) | 647 | stated | M |
| C17 | Trust in sender falls with medium–high AI assistance (workplace messages) | S15 | 2025-08 | T1 | 1,100 | stated | M |
| C18 | Computational personality-from-text correlations small–moderate (r ≈ .26–.30) | S16 | 2021 | T1 | 23 estimates | stated | H |
| C19 | Big Five ↔ word categories: observer-rated |ρ| .18–.39; self-rated only ≈ .08–.14 | S17 | 2022 | T1 | 85,724 | stated | H |
| C20 | Gmail: user-reported spam < 0.1%, never ≥ 0.3% | S18 | current | T1 | – | stated | H |
| C21 | Bulk senders (>5,000/day): marketing + subscribed mail needs one-click unsubscribe; honor within 48h | S18, S19 | current | T1 | – | stated | H |
| C22 | Average reply 3.43%, top 10% ≥ 10.7% | S20 Instantly | 2026 | T2 | "billions" | stated | M |
| C23 | Average sequence reply 4.5% (2025); "reply" undefined | S21 Hunter | 2026 | T2 | 31M | stated | M |
| C24 | Strict net-new cold average 0.45% (2025) | S22 Belkins | 2026-06 | T2 | 7.5M | stated | M |
| C25 | C-level 30.2% less likely to reply than non-executives | S1 Gong | 2026-01-29 | T2 | 1M+ sales cycles | stated | M |
| C26 | No rigorous evidence found for named "tones"; tone = 3 dials (formality, directness, warmth) set by seniority/channel/recipient writing, then learned | — | — | – | – | judgment | L |
| C27 | COUNTER: high reply rates also at 181–200 words | S21 Hunter | 2026 | T2 | 31M | stated | M |
| C28 | COUNTER: 69% of decision-makers are bothered if AI wrote the email (survey) | S21 Hunter | 2026 | T2 | survey | stated | M |
| C29 | COUNTER/support: randomized field experiments — recipient's name in subject raised leads ~31% | S23 Sahni et al., Marketing Science | 2018 | T1 | field RCTs | stated | H (RCT) |
| C30 | COUNTER: fully AI-written phishing emails performed as well as human experts' (54% each) — different context (phishing) | S24 Heiding et al. | 2024 | T1 (preprint) | ~100 | stated | M |
| C31 | CAN-SPAM covers B2B email; opt-out honored within 10 business days; up to $53,088 per violating email | S25 FTC | current | T1 | – | stated | H |
| C32 | Best-vs-worst send window gap ≈1.5–2.5 reply-rate pts; weekday mornings common default | S26 (aggregator citing ReachIQ), S27 Instantly | 2026 | T3/T2 | millions | stated | L |
| C33 | gmail.readonly is a restricted scope; storing/transmitting restricted data via servers requires a security assessment | S28, S29 Google | current | T1 | – | stated | H |
| C34 | Restricted-scope apps accessing data through a third-party server need an annual security assessment by a Google-approved assessor | S30 Google | current | T1 | – | stated | H |

## Exploration (off-brief, D41)
- Gmail access is a product constraint, not just a writing one: reading sent mail and drafting both use restricted scopes (C33). This likely forces "self-host with your own Google project" for open source (R9) → handed to AG-12.
- The AI-penalty evidence is about *disclosure*, while decision-maker surveys show *aversion*. The safe product stance is quality + founder ownership, not concealment.

## Surprises
- Belkins' 2025 vs 2026 editions disagree, largely because they count replies differently (per-step vs cumulative): benchmarks are priors, not truth.
- Reply-rate "averages" span 0.45%–4.5% by definition.
- Acceptance rate is the wrong LinkedIn KPI; openly honest notes beat clever ones.
- "Never heard back" wins replies and loses meetings — optimize for meetings, not replies.

## What would change our strategy
- Founder-voice drafts get fewer positive replies than the founder's own manual emails in the first ~50 sends → rebuild the voice model first.
- A law or Gmail policy requires AI disclosure in commercial email → revisit rule 7.
- Lane's audiences reply better on LinkedIn than email → flip channel order (A1).
- Google verification proves impractical → product ships as self-host first (AG-12).

## Unanswered / weak (carried forward)
- Q4 tone: no evidence → experiment plan: 3 tone variants per persona, ≥50 sends each, judged on positive replies (AG-5 sets the stats method).
- Q5 spam filters vs AI text: no evidence found that filters detect AI text; deliverability drivers are authentication, complaints, volume (AG-2).
- No study on B2B fintech/payments buyers specifically.

## Audit fixes (all 12 applied)
1 C11 restated · 2 C13 + rule 6 rewritten · 3 C12 +72% · 4 C19 split · 5 C15/C16 downgraded, scope noted · 6 C9 downgraded L, n/date fixed · 7 C8 contradiction dropped · 8 C4 + rule 3 fixed · 9 rules 2/4/8 judgment-labeled · 10 metadata fixed (C1, C6, C7, C10, C21, C25) · 11 counter-evidence C27–C30 added, rules 1 + 7 softened · 12 Q6 answered (rule 12), Q1 (rule 11), Q2/Q4/Q5 status, Exploration, legal floor (rule 9).
