> Audit note (D67): grounded evaluation is a design rationale, not a proven fix (C20); thresholds, uniform floor, deal weights and rollback triggers are judgment (L).
# Learning loop spec (AG-5)
> **Build spec (D100, D102):** the buildable version of this research is docs/spec/LEARNING.md. Where they differ, the spec wins.

> Serves: R5, R6, R22 · Run: 2026-11-30 · Claim IDs refer to FINDINGS (AG-5)

## 1. Data captured per event
Every event record holds: event_id, ts, account_id, contact_id, segment_id (hypothesis H1–H7 + micro-segment), variant_id (prompt/version hashes for research, draft, and policy), channel (email/LinkedIn-manual/warm-intro), step_no, inbox_id, evidence_card_ids, founder_action, outcome, outcome_ts, and auditor verdict.

| Event | Extra fields |
|---|---|
| research_done | sources[] (url, fetched_at, http_status, excerpt≤14w, excerpt_found:bool), fit_score, need_hypothesis |
| draft_created | word_count, cta_type, personalization_facts[] (each linked to an evidence card), judge_results{failure_mode: pass/fail/unknown ×3 runs} |
| founder_review | approve / edit / reject, edit_diff, reject_reason (taxonomy code), time_spent |
| sent | send_ts, deliverability state (bounce, spam flag) |
| reply | class: positive / neutral / objection / not-now / referral / unsubscribe / auto-reply / bounce; human-reply flag |
| meeting | booked_ts, held (bool), no_show, qualified (BANT-lite checklist) |
| deal_stage | stage change, amount, close reason |
| no_reply | assigned when the sequence ends + 7 days with no reply |

## 2. Per-outcome record: Facts → Hypothesis → Evidence → Independent audit → Next action
- **Facts:** only logged fields (no interpretation).
- **Hypothesis:** one sentence, written in the form "We believe [segment/message/timing] caused [outcome] because [mechanism]". It must name the MECE bucket: targeting / evidence / message / channel-timing / follow-up-meeting-prep.
- **Evidence:** counts with denominators, posterior (see §3), and the evidence cards behind them. n<20 is labeled "anecdote".
- **Independent audit:** a separate auditor (different prompt and, ideally, a different model) that sees the facts and ground truth (CRM, bounce logs, URL checks) but NOT the proposer's reasoning. It answers four questions: Is the data correct? Is there an alternative explanation (list quality, deliverability, timing, chance)? Is it a policy/legal risk? Is it "lesson / provisional / noise"? Deterministic checks can veto; the LLM auditor is advisory (C20–C22).
- **Next action:** one of keep / iterate (new variant) / retire / escalate to founder, with an owner and a review date.

Defaults by outcome (L):
- **Meeting / positive reply:** record which evidence card was referenced in the reply. Seed a "proof" item for meeting prep.
- **Objection / reject:** tag it to the objection taxonomy and feed it to the talk track. Never retarget a contact who opted out.
- **No reply:** this is not evidence against the message until n ≥ ~50 in the segment. Check deliverability first.
- **Unsubscribe / spam complaint:** an immediate guardrail event. Pause the variant if complaints rise toward 0.3% (C27).
- **Deal won/lost:** back-propagate to segment and evidence-type priors. Weight it 10x a reply for targeting lessons (L).

## 3. Stats method
- **Rates:** Beta-Binomial with a benchmark prior of weak strength (≈20–30 pseudo-sends). Example prior for positive reply per delivered contact is Beta(1,29), mean 3.3%. Show posterior mean + 90% interval everywhere, never raw % when n<100 (C25, L).
  - Example: 2/40 gives posterior 4.3% (90% CI 1.2–8.8%); 0/40 gives 1.4% (0.1–4.2%).
- **Comparisons:** P(B>A) from posterior draws. "Provisional lesson" needs P ≥ 0.90 AND n ≥ 40/arm AND the auditor passes it. "Lesson" needs P ≥ 0.95 on a pre-registered comparison, or replication in a second segment. Example: 4/50 vs 1/50 gives only P = 0.89, which is not yet a lesson.
- **Allocation:** Thompson sampling over founder-approved variants is allowed, with ≥30% uniform-random floor (TS-PostDiff spirit; C8). Re-fit weekly with a decay window (drift; C9).
- **No peeking-based stopping** with p-values (C11). Bayesian monitoring only, with decisions at pre-set checkpoints (every 50 sends per arm).
- **Unit = contact, cluster = account:** don't count 3 contacts at one account as 3 independent trials for targeting lessons (L).
- **Fast signal:** founder approve/edit/reject rates per failure mode (binary), validated judges (C15, C16).

## 4. Evaluation of agent quality
- **Code checks (block sends):** URL resolves and isn't hallucinated (C19); excerpt found on the fetched page; ≤100 words (≤80 first touch); one CTA; required CAN-SPAM elements (C26); no banned claims or invented mutual connections.
- **LLM judges:** one per failure mode, binary + "unknown", 3 runs with majority vote. Validate on 100–200 founder labels, and report TPR/TNR and κ (C13–C16).
- **Human review sampling:** 100% of sends are founder-approved, which is policy. 100% of research cards are reviewed until the judge's κ ≥ 0.7, then 20% random plus all flagged ones. Re-do error analysis on 100 fresh traces every 2–4 weeks or after any model/prompt change (C16).
- **Suites:** capability suite (20–50 real failures, start low) plus regression suite (≈100% pass required to ship a change) (C15, C23).

## 5. Safe self-improvement (proposal → rollback)
1. **Propose:** at most 1 change per MECE bucket per cycle, each tied to an audited lesson ID with expected effect + guardrail metric.
2. **Gate:** regression suite passes; frozen holdout does not drop; canary case is not "passed" (C21). A deterministic veto overrides LLM approval.
3. **Approve:** the founder approves in the UI with a diff and evidence. No self-applied changes; the proposer is not the applier (C21).
4. **Canary:** the new version goes to ≤20% of the next sends or one micro-segment.
5. **Monitor + rollback:** auto-revert to the last known-good version if bounce >1%, complaints ≥0.1%, founder reject rate +15 pts, or posterior P(worse) ≥0.9 on the primary metric. Every version is immutable and tagged (C24, C27; thresholds L).
6. **Log:** the change, approval, result and rollback all land in an append-only changelog shown on the dashboard.
