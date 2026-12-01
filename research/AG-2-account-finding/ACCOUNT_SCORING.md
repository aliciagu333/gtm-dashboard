# Account + contact scoring model (priors, updated from outcomes) — AG-2
## Account score (0–100)
- Fit 30: ICP segment match 15 · size band 10 (smaller replies more, C13) · tech/stack match 5
- Pain evidence 30: independent sourced items (job post, doc, GitHub, talk) 10 each, cap 30; URL required
- Timing 15: funding ≤7d 15, ≤21d 8, older 0 (C23, Low — timing weights are weak priors) · new exec hire 10 · launch 5 — take the max
- Reachability 15: ≥1 valid email 8 · warm path 7 (C18, Low)
- Value 10: estimated deal-size band
## Contact score (0–100)
Owns the problem 35 · seniority fit for size 25 (founder/CEO <50 employees; VP/Director 200+; C13) · email valid 20 / catch-all 8 / unknown 0 (C28, C20) · warm path 10 · public activity 10
## Rules
Work accounts in score order; contact top 1–2, wait 3+ days before a third (judgment; C12 supports only 1–2 per account); never send to unknown/invalid; record source URL + date per contact (C36).
## Learning
Beta prior per feature from these weights; outcome = qualified meeting (reply secondary); weekly update; shrink weights when n <30; log every send and outcome.
