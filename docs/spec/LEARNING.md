# LEARNING: what we capture, how we judge it, how lessons reach the founder
> Purpose: events, stage metrics, stats rules, lesson writing, stage prompts and learning guardrails · Load: warm · Updated: 2026-12-01 · Decision: D100

This builds on research/AG-5 LEARNING_LOOP_SPEC.md and METRICS.md, with STAGE_PLAYBOOKS §7 and D79–D99 overriding them. (L) = judgment.

## 1. Events captured
All events are append-only. Every event records workspace, account, contact, segment, stage, variant and prompt versions, actor and time.

| Event | Extra fields | Feeds |
|---|---|---|
| approve | single/bulk, criteria met (N of 10), held-back reason | Targeting, review health |
| skip | reason: wrong fit, bad timing, already talking, other | Targeting (not message) |
| edit | diff per step, field (subject, body, claim, CTA), editor role | Message quality; edits by others tracked separately |
| reply | intent (DATA_MODEL reply_intent list: meeting_request, interested, question_objection, referral, wrong_person, not_now, not_interested, unsubscribe, out_of_office, unsure), human flag, re-labels | Positive human reply rate |
| meeting | booked, held, no-show | Meetings per 100 accounts |
| qualified | stage checklist (pre-seed design-partner fit; seed 5 fields; A+ MEDDPICC-lite) | Held→qualified |
| commitment (pre-seed) | rung 1–5: user call, intro, artifact/data, design-partner agreement, paid pilot | Commitment rate |
| won / lost | amount, reason, 15-min win/loss note | Win rate, narrative |
| deliverability | bounce, complaint, unsubscribe | Guardrails only |
| no_reply | sequence end + 7 days | Only after deliverability is checked |

The unit is the **account** for targeting lessons (3 contacts at one company count as one trial) and the **contact** for message lessons.

## 2. Metrics per stage
| Stage | Primary | Then | Alarm only |
|---|---|---|---|
| Pre-seed | Commitment rate per held meeting (rung ≥2) | Meetings per 100 accounts | Positive human reply rate |
| Seed | Meetings held per 100 accounts | Held→qualified, qualified→won, days to close | Reply rate |
| Series A+ | Pipeline coverage, held→stage 1 | Win rate by segment and tier, cycle length | Deliverability overrides all |

Every rate shows its count and denominator.

## 3. Stats method
- **Model:** Beta-Binomial. The prior is the benchmark at weak strength (20–30 pseudo-trials), e.g. positive reply Beta(1,29). We show the posterior mean and a 90% range.
- **Display (F-S7-03):**
  - fewer than 20 trials or 5 events: counts + "Too early to tell"
  - 20–99: counts + range, no point %
  - 100 or more: % with range
- **Comparisons:** P(B>A) from posterior draws, shown as one of three states: ahead / no clear difference / behind.
- **Labels:**
  - **Too early:** below the display floor.
  - **Directional:** P ≥ 0.90, at least 40 per arm, auditor passes, but below the size needed for the effect (about 750 per arm for 3%→6%).
  - **Lesson:** P ≥ 0.95 on a pre-registered comparison, or replicated in a second segment, at the needed size.
- **Size reality:** 3%→6% needs about 750 per arm (two-sided 5%, 80% power); 1%→2% about 2,300. At 30 emails a day (about 5 new accounts a day), one mailbox reaches about 1,300 accounts a year (D87). Most message results stay **Directional**, and we say so.
- **Tests:**
  - Pre-seed tests hypotheses only, never wording.
  - Seed and A+ test one variable with a big swing.
  - Checkpoints every 50 per arm, with no p-value peeking.
- **Allocation:** Thompson sampling picks the skeleton before drafting; every sequence is still approved by the Owner. A 30% uniform floor is split across arms; refit weekly (L).

## 4. Writing lessons (weekly email = Last week card)
The email and the Last week card carry the same content (Friday in the app, plus the email).
1. **Did last week's change work?** One sentence, the number and the label, then Keep / Undo. Example: "Shorter first emails: 3 meetings from 60 accounts vs 1 from 58 before. Directional."
2. **Up to 3 lessons.** Each gives what we saw, the count over the denominator, the period, the label, "our estimate" if L, and the change it would make. Example: "Finance leads at 20–50 person companies replied more: 4 of 41 vs 1 of 39 (Oct 27–Nov 23). Directional. Suggest: rank them first."
3. **This week's plan**, linked to the Monday plan. Accepting the plan never approves a send.

**Who acts:**
- The Owner gets Keep / Undo. The Owner may delegate this to an Admin (D81, logged; send approval is never delegable).
- Admins and Members without delegation get "Suggest to {Owner}". Viewers read only.
- **Keep** applies the change beyond the canary. **Undo** reverts to the last known-good version within one cycle.
- **No answer within 7 days:** the change stays at canary size and is never expanded (L).

Lessons are written from structured fields and counts only, never from prospect free text.

## 5. Decision rules → stage prompts
The rules run weekly. Each one fires a prompt on the Accounts tab and in the weekly email; none applies itself. Before any "no replies" rule fires, deliverability is checked. If it is flagged, the prompt says "Fix sending health first".

| Stage | Trigger (all L, editable) | Prompt |
|---|---|---|
| Pre-seed | 2 batches (~80 accounts), 0 positive human replies | Keep / Reframe / Kill the hypothesis |
| Pre-seed | ~400 accounts, 0 replies | Kill or rewrite the hypothesis |
| Pre-seed | Meetings + a rung ≥2 commitment | Keep, and show the next rung ask |
| Pre-seed | 3 interviews in a row with no new need, or 20–30 total | Stop interviewing; write it up |
| Seed | <2 meetings per 100 after 200 accounts | Change segment or angle, not wording |
| Seed | One segment ≥2x meetings/100 | Shift 70% of volume there, within caps |
| Seed | Held→qualified <40% (≥10 held, L) | Tighten the ICP |
| Seed | Qualified→won <15% after 10 opps | Fix narrative and proof |
| A+ | Coverage short for 2 weeks | Pull from the watch list, not more sends |
| A+ | Held→stage 1 <40% | Tighten the ICP |

## 6. Founder data replaces benchmarks
- Every threshold shows its source or "our estimate", and the founder can edit any of them; edits apply next week.
- With a weak prior, the founder's own data dominates after about 30 trials.
- After about 200 accounts or 10 opportunities (F-S7-11), the label changes from "Benchmark" to "Your numbers". Relative rules then re-anchor to the founder's trailing 8-week rate, for example "below half your usual rate" (L).
- The forecast refits every 25 delivered contacts.

## 7. Guardrails on learning
| ID | Rule | Where |
|---|---|---|
| LG-1 | Learning never raises volume. It only reallocates within the caps (GC-B1–B4). No lesson may change a cap, ramp, window, threshold, gate or the bulk-approve bar | Policy layer refuses these fields |
| LG-2 | Auto-replies, OOO, bounces and opt-outs are never message-quality signals. Learning counts positive human replies, meetings, commitments, qualified opps and wins only | Event filter |
| LG-3 | No learning from LinkedIn-derived data or untrusted free text | Pipeline |
| LG-4 | No self-applied change. The proposer is not the applier. One change per bucket per cycle, Owner approval, canary ≤20% | API |
| LG-5 | Auto-rollback on bounces >1%, complaints ≥0.1%, Owner reject rate +15 points, or P(worse) ≥0.9 | J |
| LG-6 | "No reply" is not evidence against a message until about 50 in the segment and deliverability is clean | Rule engine |
| LG-7 | Skip reasons teach targeting; non-Owner edits never count as Owner preference | Event model |
| LG-8 | Habituation check: a long run of 100% approvals with zero edits prompts a spot-check (L) | J |
| LG-9 | Suppressed people are never retargeted or used as lookalike seeds | DB |

Test for each rule: given a lesson that violates it, when it is proposed, then it is refused and logged.
