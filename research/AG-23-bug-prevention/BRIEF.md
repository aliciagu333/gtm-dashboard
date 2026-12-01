# AG-23 Bug prevention — Brief
> Serves: R12, R20, R34 · Decisions: D105 · Format: STANDARDS §10 (template revised after P1 retro, D63) · Asked in M64

## Questions
1. What bugs can arise building this product, per domain: (a) web app and interactions, (b) database, row security and sign-in, (c) email sending, reply capture, jobs, scheduling and webhooks, (d) AI agents and web research, (e) how an AI coding agent builds from prompts, plus web security?
2. For each bug: the concrete failure in this product, the prevention rule, and an automatable test that proves it is absent.
3. Which build-process practices most reliably make an AI coding agent deliver working features first time (every control does what the spec says)?

## Metric definitions
Bug = behaviour that differs from docs/ (FEATURES tests, GUARDRAILS_CODE, SCREENS_SPEC, DATA_MODEL) or that harms a founder, recipient or the product. Severity: critical (sends wrongly, leaks data, breaks a law/platform rule), major (feature fails or misleads), minor.

## Evidence bar
Tiers T1–T4 (§7). Vendor docs, RFCs, issue trackers = T1; engineering blogs T2; detailed postmortems, GitHub issue threads T3. Every catalogue row sourced or labelled judgment (L).

## Counter-evidence to seek
Per domain ≥2 searches for "not actually a problem" / "fixed in version X".

## Legal / platform floor
CAN-SPAM, GDPR/UK GDPR, CASL; Google/Yahoo sender rules, RFC 8058; Gmail API terms and quotas; LinkedIn user agreement; WCAG 2.2 AA; OWASP Top 10 and LLM Top 10.

## Exploration (~20%)
Bug classes outside the brief.

## Done when
FINDINGS (merged from 5 domain files A–E), SOURCES, AUDIT by an agent that never saw the reasoning, and docs/spec/BUG_PREVENTION.md mapping every bug to a home build prompt with a proof test (validator-checked).
