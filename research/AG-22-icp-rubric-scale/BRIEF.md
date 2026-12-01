# AG-22 Brief — 10/10 ICP rubric + scale to tens of thousands of accounts
> Serves: R1, R2, R28, R35 · Budget: ≤40 web calls · Output: FINDINGS.md, SOURCES.md, PLAYBOOK.md

## Product context
Open-source, review-first AI outbound for founders. Research agents build an ICP from raw facts → ranked accounts with cited, dated evidence → email + LinkedIn sequences (founder approves each account's whole sequence once; every reply approved; founder presses LinkedIn Send; ≤30 sends/day ramping from 10; opt-outs automatic ≤48h) → meetings with a stage-specific "what to say" kit → weekly learning. The founder picks THEIR company's stage (pre-seed / seed / Series A+); stage changes research, ICP rubric, messaging, sequence, CTA, meeting goal, metrics. ICP fit is shown as "meets N of 10 verified criteria" (count of sourced facts, never an AI confidence %). Prior work (do not repeat, build on): AG-1 FINDINGS (Mom Test, commitment ask, stage paragraph), AG-2 ACCOUNT_SCORING, AG-4 REPLY_PLAYBOOK, AG-11 MEETING_KIT_SPEC/CLOSING_PLAYBOOK, AG-3 if present (messaging), AG-17 market scan.

## Evidence rules
research/_AGENT_RULES.md. Prefer primary/peer-reviewed and named practitioners with data; label vendor claims; High needs ≥2 independent sources; L = judgment. Paraphrase; no quote >15 words. Run ≥2 counter-evidence searches. Note personas where relevant: A pre-PMF technical founder · B seed founder · C GTM operator · D non-technical solo founder · E enterprise/regulated seller · F agency · G first sales hire · H viewer.

## Return format (text; harness blocks writes)
=== FILE: FINDINGS.md === (conclusions + claims table C#|claim|source|date|tier|n|stated/inferred|conf) · === FILE: SOURCES.md === · === FILE: PLAYBOOK.md === (the deliverable described below). Start the reply with a 6-line summary.

## Questions
1. What makes an ICP definition and account-fit score trustworthy? Evidence on ICP fit vs win rate/ACV/retention (named studies, vendor data labelled), fit vs intent vs timing, firmographic/technographic/behavioural/trigger criteria, negative (disqualifying) criteria, how experts (e.g., Winning by Design, Pavilion, OpenView, Gartner, Forrester, practitioners) build ICPs, and how ICPs change by stage.
2. A defensible 10-criterion rubric design: which criteria types belong (fit, acute pain, trigger/timing, reachability of the right person, ability to buy, strategic value, negative filters…); how each is verified from public sources with a date; how "N of 10 verified" should be displayed and used for ranking without a fake probability.
3. Evidence for using sourced, verifiable criteria rather than black-box scores (calibration, explainability in sales tools).
4. Scale: how to build tens of thousands of accounts — data sources (public web, company registries, job boards, GitHub, news, app stores, review sites, data APIs like Apollo/People Data Labs/Crunchbase — labelled as options, costs), accuracy/decay rates of B2B data (e.g., annual decay %), deduplication, refresh cadence, cost per researched account, and legal/compliance limits (GDPR legitimate interest, CAN-SPAM, LinkedIn data rules, robots/terms).
5. How to prioritise a large account bank when sending is capped (≤30/day per mailbox): tiering, freshness, triggers.
## Deliverable: PLAYBOOK.md
(1) rubric design principles with evidence; (2) a generic 10-criterion template (criterion, how verified, source types, freshness limit, why it predicts buying); (3) how the template changes for pre-seed / seed / Series A+ (table); (4) display rules ("meets N of 10", per-criterion sources, no %); (5) scale plan: sources, costs, refresh, dedupe, accuracy checks, compliance; (6) prioritisation under the send cap.
