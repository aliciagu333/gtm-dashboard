# AG-14 Human-AI interaction + design foundations — Independent audit
> Auditor run: 2026-12-01 · Fresh-context agent · Tool calls: 16 of 20 · Files audited: BRIEF, FINDINGS, SOURCES, DESIGN_RULES, read against _AGENT_RULES.md

## Verdict: PASS WITH FIXES
The sources are real: 14 spot-checks loaded, none false. Two claims were worded more strongly than their sources. Six confidence labels were wrong. DESIGN_RULES conflicted with project rules on who approves sends, the daily cap and the send path, and left out the 48-hour opt-out. Personas E, F and G were poorly served.

## Spot-check table
| Claim | Result | Note |
|---|---|---|
| C6 | Partly | Misuse 28.2%→41.3%, n=252 correct. 26–29% detection only without support; 74–76% with support. |
| C8 | Verified | Random citations raised trust; checking lowered it. |
| C9 | Verified | Paper says "displaying confidence", not "uncertainty highlighting". |
| C10 | Verified | n=404. |
| C12 | Verified (narrow) | Says test mitigations; nothing on confidence scores. |
| C13 | Verified | Also: review latency rose ~3.5×; KDD 2026 SE 3.0 workshop. |
| C14 | Verified | Single-author preprint; model + 125 actions. |
| C19 | Verified | Updated 2026-10-23. |
| C21 | Verified | — |
| C22 | Verified | — |
| C23 | Verified | Missing caveat: mixed internal/external systems can be in scope. |
| C24 | Verified | July 2026 changelog; `-b radix`; migration skill exists. |
| C26 | Verified | All 9 npm versions, dates, licences match (rechecked 2026-12-01). |
| C29 | Verified | No-alerts group differed only on anxiety. |

Not checked: C25, C31.

## Confidence-label issues
C24 → High*; C25 → High* (Recharts v3) / Med (accessibility); C26 → High*; C13 → Med (single paper; C15 anecdote, C14 model); C10 → Med; C6 → drop C12 from support; C7 → Med (AG-7 C24 review likely includes S7). C1–C5, C21–C22 and C8+C9 acceptable.

## Brief coverage
| # | Question | Status |
|---|---|---|
| 1 | HAX + PAIR → UI rules | Answered (PAIR partial: one chapter) |
| 2 | Trust, sources, uncertainty, undo | Answered |
| 3 | Small-sample metrics + dashboards | Partial (no Tufte or recent HCI study; Wilson source not retrieved; thresholds L) |
| 4 | WCAG 2.2 AA + plain language | Answered (UK Equality Act not researched) |
| 5 | Multi-role IA, approvals | Partial (one practitioner source) |
| 6 | Component library | Answered (Mantine/Chakra/Base UI accessibility unaudited) |
| 7 | Notifications | Answered (Med; phone study, India) |

## DESIGN_RULES conflicts found
- Founder approves every send: rules 33, 37 let Members send. Conflict.
- LinkedIn by hand: no rule for what "Approve" does on LinkedIn. Gap.
- Cap 30/day from 10: G17 caps editable with no ceiling; rule 37 allowed >N/day; ramp missing. Conflict.
- Opt-out 48h: missing.
- Send path: G16 and rule 11 assumed mailbox features (unsend window) the send path does not provide. Conflict.
- No numeric confidence: consistent; add a plain-words tooltip on ranges.

Unsupported "evidenced" parts: rules 6, 10, 12 (time trigger contradicts C13), 13/40 (C14 is about escalation, not queue size), 15 ("5+"), 18, 39.

## Persona coverage
A yes · B mostly (no teammate-drafts flow) · C partly (no bulk triage, no hand-off) · D partly (keyboard-first, no guided week, no plain-word ranges) · E weak (no audit export, retention, compliance step, GDPR) · F partly (no client approval, per-client caps, isolation) · G weak (could send; review-health surveillance) · H mostly (hide agent and approval controls).

## Required fixes (15) — all applied 2026-12-01, see Fix log
1. C6 detection with/without support. 2. C9 wording → "displaying AI confidence". 3. C13 latency + workshop, Med; Concl. 5 Med. 4. C15 Med (T3). 5. C10 Med. 6. C24 High*, C26 High*, C25 split. 7. Drop C12 from C6 support. 8. C7 Med. 9. Rules 33/37: Owner approves every send; Members propose. 10. Hard cap 30/day, ramp from 10, "x of cap", queue = min(cap, time budget). 11. New opt-out rule + real-time alert. 12. Fit G16/rule 11 to the actual send path; unsend = in-app hold. 13. New LinkedIn rule. 14. Relabel L parts of rules 6, 10, 12, 13, 15, 18, 39, 40; rule 12 trigger = accept-as-is up + edit rate down over 2+ weeks. 15. Persona rules for E, F, G, H.

## Optional improvements
C23 caveat; rule 11 WCAG 2.2.1/4.1.3; rule 18 tooltip for D; recent HCI uncertainty study; retry Wilson source; axe test Base UI vs Radix before locking; GDPR basics; rule 34 colour not sole cue.

## Fix log
- 2026-12-01: Required fixes 1–15 applied by the orchestrator, plus optional C23 caveat, rule 11 WCAG 2.2.1/4.1.3, rule 18 tooltip, GDPR basics (rule 44), rule 34 text badge.
- Fix 12 resolution: the auditor read "read-only Gmail" as a product rule. In the project it is Claude's own access during planning. The product sends via gmail.send only (hosted Phase A, AG-12 TECH_DESIGN). G16 and rule 11 were rewritten to that path: mailbox shown, no recall once sent, in-app hold before hand-off.
- New rules 41–48 (section H) and persona rules are judgment (L) built on AG-6 guardrails and PERSONAS.md.
- Deferred to P4b gap list: Tufte/recent HCI uncertainty study, Wilson source retry, axe comparison of Base UI vs Radix, UK Equality Act.
