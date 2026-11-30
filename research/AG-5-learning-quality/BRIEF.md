# AG-5-learning-quality — Brief
> Serves: R5, R6, R22 · Phase: P2 · Template: research/_BRIEF_TEMPLATE.md (D63) · Rules: _AGENT_RULES.md

## Questions
1. How can an outbound system learn from small samples (tens to hundreds of sends)? Bayesian priors from benchmarks, Thompson sampling/bandits vs A/B tests, minimum sample sizes, avoiding false lessons.
2. How to structure facts → hypothesis → evidence → independent audit → next action for each outcome (accept/reject/no reply/meeting/deal).
3. Evaluating LLM agents (evals, LLM-as-judge reliability, human review sampling) for research accuracy and draft quality.
4. Metrics + forecast: set a research-based meetings target for ~50–100 accounts in 48h; forecast model with uncertainty (test assumption A2).
5. How should the system propose MECE improvements to itself safely (approval, rollback)?

## Metric definitions
Judge recommendations by their effect on qualified meetings booked and deals closed (north star), and name the exact metric each source uses.

## Evidence bar
STANDARDS §7: High needs ≥2 independent sources incl. one T1/T2; record n, period, audience.

## Counter-evidence to seek
At least 2 targeted searches for results contradicting the expected answer.

## Legal / platform floor
Note any laws or platform terms that bound the answer.

## Exploration (~20%)
Off-brief findings that would change the strategy.

## Deliverables
FINDINGS.md, SOURCES.md. Deliverable: LEARNING_LOOP_SPEC.md (data captured per event, update rules, stats method, audit step) and METRICS.md (metric tree incl. deal stages, targets with ranges).

## Done when
Every question answered or listed under Unanswered / weak; claims 100% tagged; independent AUDIT done and fixes applied.
