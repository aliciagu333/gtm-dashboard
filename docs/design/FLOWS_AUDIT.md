# FLOWS / IA / PERMISSIONS audit (P4b step 3)
> Purpose: independent check of the step-3 design package · Load: cold · Updated: 2026-12-01 · Format: fresh-context reviewer, read-only, no web calls; coverage checked by script
> **Superseded where it conflicts (D99, D102):** current build references are docs/design/SCREENS_SPEC.md, DESIGN_V2.md, UI_COPY.md, STYLE_TOKENS.md + tokens.css, STAGE_PLAYBOOKS.md, FEATURES.md and docs/spec/*. Kept for history and rationale.


## Verdict: PASS WITH FIXES
Well structured; core send path safe. Seven blocking problems:
1. FL-06 sent booking confirmations/reminders from a "pre-approved template" — breaks item-by-item approval (D79).
2. Agency model contradictory: agency both Admin and Owner slot; send rights returned if the Guest was removed; client mailbox couldn't be connected.
3. Opt-out rule unmeetable on the D manual fallback (replies in D's own inbox).
4. Reply capture (Phase A forwarding filter) never set up anywhere.
5. First-value draft failed F-S3-02 (identity collected later).
6. Guest permissions didn't match screens.
7. D80 appeared missing (auditor saw a stale staged copy; D80 exists on the device — verified).
Counts confirmed: Must 81 · Should 33 · Later 7 = 121 (v2.1). No duplicate IDs.

## Other findings
- 14 Must F-IDs on no screen or flow; 13 screens in no flow; J6 (pipeline mode), J12, J13 gaps.
- Object model missing Task, Commitment, Sign-off, Invitation, Data request, Notification preference, Cost run, plus fields; discovery stages started at "Segment".
- Cap: "30 of 30" hard-coded; what counts unclear; carry-over; no spacing.
- Persona walkthrough issues: A segment instructions conflicting; B no account-review flow; C typed as Member; D jargon and legal-identity blockers, no reply prompt; E sharing level Should, slip defaults; F agency holes; G ownership Should; H redaction setting missing.
- 14 missing failure/empty states (send failure, hard bounce, reply during schedule, Owner away/recovery, 0 accounts, expired links, cancelled meetings, LinkedIn opt-out, Member cost cap, mode switch, empty lists).
- Targets not measurable: FL-01 clock, FL-03 vs DESIGN_BRIEF, FL-04 "instantly", FL-05 human dependence, FL-06 "≤1 min", FL-12 untimed.
- Should/Later leakage in 9 places.

## Required fixes (30) — all applied 2026-12-01
See FLOWS.md change log, FEATURES.md v2.2 (new/changed: F-S1-10, F-S3-02, F-S3-15, F-S4-01, F-S4-04, F-S4-05, F-S4-07, F-S4-08, F-S4-11, F-S4-15–17, F-S5-10, F-S5-12, F-S6-08, F-S8-01, F-S8-03, F-S8-04, F-S8-07a/b, F-S8-13, F-S8-15a/b, F-S8-16, F-X-11), IA.md v2, PERMISSIONS.md v2, D81.

## Optional improvements
Applied: neutral labels instead of real names in design docs; SCR-21 shows verdict + range; cross-client list (Should); "about N more sends" + date in FL-12; warm-up 14–28 days (D66); oldest-proposal age and "no replies captured" in digest. Logged for P4c: two-auth-mode note for agencies (password sign-off link vs magic-link Owner login); test-plan walkthroughs for agency Owner/Admin hand-off and fallback reply check.

## Fix log
- 2026-12-01: fixes 1–30 applied. Coverage re-run by script: 0 Must orphans (non-UI Musts listed in IA §7); unused screens only SCR-23/24 (Should), now referenced in FL-13.
- New counts: Must 87 · Should 36 · Later 7 = 130 rows (v2.2).
