# AG-15 User-flow gaps — Independent audit
> Auditor run: 2026-12-01 · Fresh-context agent · Calls: 11 of 15 · Files: BRIEF, FINDINGS, SOURCES, FLOW_PATTERNS vs _AGENT_RULES.md

## Verdict: PASS WITH FIXES
9 of 14 spot-checks fully verified; none failed to load. Four claims overstated or misread their source (C3, C10, C22, C25). C23 was contradicted by S15. Two labels broke the rules (C12, C24). F9 conflicted with D80 (agency Guest approval). Flows did not say how replies, opt-outs and meetings are captured under gmail.send only.

## Spot-checks
C1 ✓ · C2 ✓ · C3 Partly (Gong lists typical values 7/14/7 and 4/7/4) · C4 ✓ · C5 ✓ (Dry run web-only, paid add-on) · C6 ✓ (contact's primary email, must be on invite) · C10 Partly (10 campaign steps + separate sections) · C13 ✓ · C19 ✓ · C20 ✓ · C22 Partly (allowlist + classifier for risky only) · C23 Contradicted (term used earlier by S15) · C24 ✓ · C25 Partly (assumed approval after written deadline notice) · C26 ✓ · C28 ✓

## Label issues
C12 High → Med (absence claim) · C24 Med–Low → Low · C23 rewrite · C22 text fix · undated High* pages marked "undated, fetched 2026-12-01" · counter-evidence searches and persona tags missing (process gaps).

## Coverage
Q1 Partial (Notion AI, Linear, activation data missing) · Q2 Answered · Q3 Answered (minor gaps) · Q4 Partial (Apollo nav) · Q5 Answered · Q6 Partial/weak · Q7 Partial (lemlist, guest-link leads not fetched).

## Budget overrun
40 vs 35 calls (+14%). Disclosed; does not invalidate claims (sampled sources sound). Process breach: over-budget claims not identified — now listed (C25, C26, C28, C29).

## Required fixes (13) — all applied 2026-12-01
1 Gong typical values in C3/Concl. 1/F6 · 2 Instantly steps wording · 3 C22 wording · 4 C23 rewrite · 5 "assumed approval after written deadline" · 6 C6 wording · 7 C12 Med, C24 Low · 8 F9 agency Guest approval · 9 capture sources under gmail.send only (booking webhook/button; forwarding filter/Replied button/paste; hosted one-click unsubscribe + triage) · 10 LinkedIn hand-send + 10→30 ramp in F7 · 11 guest links never approve sends; no bulk send approval · 12 persona notes added to conclusions and F3–F9 (per-claim tags not added; noted) · 13 over-budget claims listed; counter-evidence gap noted.

## Optional (applied: pros added to cons-only patterns; hypotheses + metrics on F1/F7; Dry-run note; undated note). Not applied: fetch Gong briefs, AI Briefer, lemlist agency (logged as open).

## Follow-through into design docs
Fix 9 requires FEATURES/FLOWS changes: hosted one-click unsubscribe link in every email and a reply-forwarding setup step in FL-02 — carried into the FLOWS_AUDIT fix round.
