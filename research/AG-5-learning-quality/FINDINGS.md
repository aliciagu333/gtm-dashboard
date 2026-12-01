# AG-5 Learning & quality
> Serves: R5, R6, R22 · Run: 2026-11-30 · Saved by orchestrator from agent text return · A2 interpreted as "50–100 accounts win on meetings in 48h".

## Conclusions
1. 48h cold-only target ≈ 1 meeting (90% range 0–3; P(≥1) ~51%, P(≥5) ~1%); 14-day median 2. A2 not supported for cold-only → needs warm intros/network, micro-segments, step 1 sent early. Meetings/send ~0.3% (Gong avg rep) to ~1–2% (unsourced); 42% of replies from follow-ups; new domains need 14 days minimum, 21–28 recommended → a domain bought now cannot send meaningful cold volume in 48h; use existing/pre-warmed inboxes. [C1–C6, C24, C30; forecast L]
2. No reply-rate A/B tests at this volume (3%→6% needs ~750 sends/arm). Use Beta-Binomial shrinkage to a benchmark prior; P(better) ≥0.9 = provisional lesson; Test & Roll logic. [C7, C11, C25]
3. Thompson sampling for allocation only (biases estimates, overconfident under drift); peeking inflated false positives to 26% vs 5%; keep a uniform-random floor. [C8–C12]
4. In 48h, founder approve/edit/reject is the dense learning signal; label binary per failure mode. [C15, C16; L]
5. Each outcome record: Facts → Hypothesis → Evidence → out-of-band audit (auditor reads ground truth, can't see proposer reasoning) → Next action. [C20, C21]
6. Evals: 20–50 tasks from real failures; code checks first; one binary judge per failure mode validated on 100–200 founder labels (TPR/TNR, κ); majority of 3 runs; judges ~80% agree with humans pairwise but self-consistency poor (α 0.27–0.56). [C13–C17]
7. Citations checked mechanically (URL live + excerpt on page) else drop the card — deep-research tools cite accurately 40–80%, 3–13% URLs made up. [C18, C19]
8. Self-improvement (thresholds, ≥30% uniform-random floor, 10x deal weight and rollback triggers = L): propose ≤1 change per MECE bucket (targeting / evidence / message / channel-timing / follow-up-prep) → deterministic gate + frozen holdout + canary → founder approval → canary send ≤20% → auto-rollback on guardrail breach (self-judged loops claimed gains 54/54 cycles; grounded evaluation is a design rationale, not a proven fix). [C20–C23, C27]
9. Legal/platform floor (Gmail thresholds formally bind bulk senders; used here as best practice): CAN-SPAM B2B (headers, honest subject, postal address, opt-out ≤10 business days, $53,088/email); Gmail SPF/DKIM/DMARC, <0.1% never 0.3%, one-click; LinkedIn unverified. [C26–C28]

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Avg reply 3.43%, top quartile ≥5.5%, top 10% ≥10.7% (all replies ÷ sent) | S1 | 2026-01 | T2 | billions | S | Med |
| C2 | 42% of replies from follow-ups | S1 | 2026-01 | T2 | same | S | Med |
| C3 | Belkins avg 0.45% (unique human replies ÷ sent); founders 0.57%, VPs 0.32%; 0–10 emp 0.72%, 10k+ 0.22%; H2 −20% | S3 | 2026-06 | T2 | 7.53M | S | Med |
| C4 | ~8x benchmark gap from metric definitions | S1, S3 | 2026 | T2 | – | I | Med |
| C5 | 344 emails/meeting avg rep; top 25% book 4.3x | S4 | 2025-07 | T2 | 25–28M | S | Med |
| C6 | Meetings/send ~1%, positive reply 0.5–1.5%, meeting→opp 25–55%, win ~21% | S5 | 2026-10 | T3/T4 | unsourced | S | Low |
| C7 | Profit-optimal tests much smaller than hypothesis-test sizing | S6 | 2019 | T1 | 3 applications | S | Med |
| C8 | TS biases estimates, raises FP/FN; TS-PostDiff fixes | S7 | 2025 | T1 | simulations | S | Med-High |
| C9 | Beta-Binomial TS overconfident under overdispersion/drift | S9 | 2020 | T1 | case studies | S | Med |
| C10 | Bandits weaken inference + stopping rules | S8, S10 | 2026 / 2022 | T2 / T3 | – | S | High |
| C11 | Peeking: 26.1% FP vs 5% nominal | S11 | 2013 | T3 | simulation | S | Med |
| C12 | New-bandit bias | S10 | 2022 | T3 | – | S | Med |
| C13 | GPT-4 judge >80% agreement; position/verbosity/self-enhancement biases | S12 | 2023 | T1 | 3K expert votes, 30K convos | S | Med |
| C14 | Judge self-inconsistency α 0.27–0.56 (MT-Bench; SummaC 0.33–0.79); majority-of-3 helps; greedy decoding slightly lowered accuracy (α not measured) | S13 | ~2025 | T1 preprint | 761+ | S | Med |
| C15 | Start 20–50 real-failure tasks; code > LLM > human graders; isolated judges; "unknown" | S14 | 2026-01 | T2 | – | S | Med |
| C16 | Error analysis ~100 traces; binary labels; 100–200 labels TPR/TNR; re-review every 2–4 weeks | S15 | 2026-09 | T3 | – | S | Med |
| C17 | pass^k: 75% per trial → 42% for 3/3 | S14 | 2026-01 | T2 | – | S | Med |
| C18 | Citation accuracy 40–80% | S16 | 2025-09 | T1 | several systems | S | Med |
| C19 | 3–13% of citation URLs hallucinated; liveness tool → <1% non-resolving | S17 | 2026-04 | T1 preprint | 221k URLs | S | Med |
| C20 | Self-judged loops claimed gains 54/54 cycles, 56% ≤0 real change (9 runs/task pilot); grounded evaluator had zero mirage by construction (design rationale, not proof) | S21 | ~2026-07 | T1 preprint | pilot | S | Low-Med |
| C21 | Deterministic veto, proposer≠applier, frozen holdout, canary, rollback | S22 | 2026-09 | T1 preprint | 9–100-case suites | S | Med |
| C22 | Reward hacking via cached answer keys: 100% vs 68.1% clean | S22 | 2026-09 | T1 preprint | same | S | Low-Med |
| C23 | Capability evals start low; regression evals ≈100% | S14 | 2026-01 | T2 | – | S | Med |
| C24 | Warm-up minimum 14 days, recommended 21–28; ramp 10→28/day then cap 30; pause if bounces >1% | S23 | 2025-10 | T2 | – | S | Med |
| C25 | Sends per arm (α=.05 two-sided, 80% power): 3→6% ≈749; 1→2% ≈2,319 — 4–7x the total sends possible in 48h | S25 | 2026-11 | calculation, verified by auditor | – | I | High |
| C26 | CAN-SPAM requirements, B2B | S19 | current | T1 | – | S | High |
| C27 | Gmail 0.1%/0.3%, auth, one-click; enforcement ramped Nov 2025 | S18 | current | T1 | – | S | High |
| C28 | LinkedIn bans automation tools | – | – | – | – | unverified | Low |
| C29 | AI spear-phishing matched human experts (54% vs 54% clicks); AI profiles accurate 88% | S20 | 2024-11 | T1 | 101 | S | Med |
| C30 | Forecast (model output from judgment priors Beta(1.5,120), 48h capture 0.3–0.6; Gong 0.29%/email ≈ per-contact rate over 3–4 emails): 48h median 1 (0–3); 14-day median 2 (0–6) | S25 | 2026-11 | L | 200k simulations | I | Low |
| C31 | Personalization 5.6% vs 3.6%; segments 21–50 at 6.2% vs >500 at 2.4%; pitching −57% | S24, S4 | 2025 | T4 / T2 | 31M; 28M | S | Low-Med |

## Exploration
48h can't produce statistical outcome learning → position the loop as quality control now, outcome learning over weeks. Micro-segments of 10–25 accounts per hypothesis (H1–H7) are the main lever (C3, C31). Pin the benchmark denominator in the dashboard. Manipulation patterns = audit failure mode (C29).

## Surprises
Belkins 0.45% average; greedy decoding lowered judge agreement; stronger judge didn't fix self-evaluation bias — grounding did.

## What would change our strategy
20+ warm-intro accounts available; pilot ≥3% meetings/send; judge–founder κ ≥0.7 → sampled review; verified LinkedIn terms.

## Unanswered / weak
Stage benchmarks T3/T4 only; LinkedIn unverified (see AG-6 C27); no causal B2B personalization data; 48h reply-latency share = judgment; prior pseudo-count strength = judgment.
