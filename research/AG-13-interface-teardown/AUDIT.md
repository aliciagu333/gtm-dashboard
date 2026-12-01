# AG-13 Interface teardown — Independent audit
> Auditor run: 2026-12-01 · Fresh-context agent · Tool calls: 15 of 20 (13 WebFetch) · Files audited: BRIEF, FINDINGS, SOURCES, PATTERN_LIBRARY, read against _AGENT_RULES.md

## Verdict: PASS WITH FIXES
The sourcing is mostly good. All 13 pages fetched loaded and support the core of their claims. No claim was fabricated. Still, four claims say more than their source does. One recommendation went against the founding rule that the founder approves every send. Several confidence labels broke the High rule. Brief coverage is partial on 5 of the 7 questions. The pattern library was missing parts the brief requires: 2–3 patterns per screen, pros and cons, and persona notes.

## Spot-check table
| Claim | Source | Result | Note |
|---|---|---|---|
| C4 Linear triage keys + snooze | S2 | Verified | 1/2/3 or MM/H correct; snooze returns at a set time or on new activity, whichever first. |
| C5 Linear G→T, rotation, AI suggestions | S2 | Verified | Triage Intelligence and rotation need Business/Enterprise. |
| C6 Instantly approval → Autopilot, pauses with reason | S3 | Verified | Pauses for missing info, unclear context or low confidence; reason in Activity Feed. Autopilot needs Hyper Growth plan or higher. |
| C7 / C10 Instantly Slack attachments; 5 credits per reply | S3 | Verified | Charged whether sent, edited or ignored. Label-restriction surprise verified. |
| C9 Linear Priority tab vs Other | S21 | Partly | Priority tab + user-set sources/filters confirmed; "Other" only in screenshot alt text. |
| C11 Clay reasoning per field | S11 | Verified | — |
| C12 HubSpot outreach queue + credits | S5 | Verified | Credits per lead that receives generated outreach; never-sent billing not stated. |
| C13 / C14 Ramp buckets, log, thresholds | S13 | Verified (wording) | Middle bucket is "Review recommended". |
| C15 Ramp visibility | S13 | Partly | Admins can widen visibility to all reviewers. |
| C18 Bias-in-the-loop study | S14 | Verified | n=2,784, randomized, preprint; Med correct. |
| C20 / C21 Pipedrive rotting | S8 | Verified | Pipedrive names the false-positive issue itself. |
| C22 Gong 8 warnings | S6 | Partly | Per-warning time limit not stated; trigger time customisable. |
| C23 HubSpot meeting prep | S12 | Verified | Outcome edited in the Schedule tab. |
| C25 / C26 lemlist | S17 | Verified | "Permanent and irreversible". |
| C30 / C31 HubSpot permissions + approvals | S19 | Partly | View has no "None"; Create is a toggle. |
| C32 Smartlead client portal | S9 | Partly | Name shown is the company name set at client creation; white-label not confirmed. |

Not checked: C1–C3, C8, C16–C17, C19, C24, C27–C29, C33–C34.

## Confidence-label issues
- C19 "High as a problem" rests on one T3 press piece + one unreviewed preprint → Med.
- C36 asserts effectiveness ("work best") from two descriptive sources → L, or reword descriptively.
- C35 is fine at High as a description only, not as evidence of performance.
- C25 Med vs C26 High*: defensible (doc is High* for "lemlist says X"; thresholds aren't a statistical test); make the reasoning explicit.
- Vendor help docs tagged T1: acceptable under the brief; add a note that T1 here means "vendor's own docs (High* scope only)".

## BRIEF coverage
| # | Question | Status | Gap |
|---|---|---|---|
| Q1 | Information architecture | Partial | Only Attio, Linear. HubSpot, Apollo, Clay, Folk, Twenty not checked; no small-team evidence. |
| Q2 | Review / approval queues | Answered (tool gaps) | Smartlead/lemlist inboxes, AiSDR, 11x missing; Artisan from G2 only. |
| Q3 | Account / evidence display | Partial | Common Room, UserGems, Apollo missing; "scannable" mostly judgment. |
| Q4 | Meeting prep + pipeline | Partial | Gong/Fathom/Momentum briefs, Attio/HubSpot deal boards missing. |
| Q5 | Onboarding to first value | Partial | Clay, Notion AI, Linear, Instantly missing. |
| Q6 | Learning / insight surfaces | Partial | lemlist only. |
| Q7 | Settings, roles, agencies | Answered | Attio permissions, named-approver routing missing. |
| — | Counter-evidence | Partial | No complaint counts. |
| — | PATTERN_LIBRARY | Partial | Meeting kit + Lessons 1 pattern; pros/cons missing in 8 sections; persona notes in 4 of 11. |

## Pattern library check
- No copying of proprietary design or wording found. Gong's 8 warning names are listed verbatim in FINDINGS as description; the product must not reuse that exact list.
- Unsupported (L) recommendations: §2 sales-hire routing cited to C31; §1 Attio workspace-menu reference uncited; "auto-handle the rest" contradicts founder-approves-every-send; §10 "connect email seeds accounts" doesn't transfer to cold outbound; §9 weekly digest rests on weak evidence; HubSpot "never-sent billing" unverified.

## Persona coverage
A and B merged under Founder; D has no notes; E wrongly folded under Founder; H only in §1 and §11.

## Required fixes (all applied 2026-12-01 by orchestrator — see "Fix log")
1. Remove "auto-handle the rest" (Concl. 6, PL §2).
2. C22 / Concl. 8: per-warning time limit not stated.
3. C30 / Concl. 12: correct HubSpot scopes.
4. C32 / Concl. 12 / PL §11: company name, white-label not confirmed.
5. Concl. 13 + Surprises: HubSpot charges per lead receiving outreach; never-sent billing is Instantly only.
6. C19 → Med.
7. C36 → descriptive wording, High.
8. C13 middle bucket = "review recommended".
9. PL §2 sales-hire routing → L, no citation.
10. PL §1 Attio workspace menu → remove reference.
11. PL §10 → mark L; outbound targets mostly not in inbox; sample workspace / ICP-first start.
12. Per-archetype notes for A–H, esp. D and E; viewer notes on Account, Evidence, Meeting kit, Pipeline.
13. Second pattern for Meeting kit and Lessons; pros/cons in all sections.
14. Add Partial items to "Unanswered / weak".

## Optional improvements
Plan gates for C5/C6; Ramp reviewer widening for C15; "Other" note for C9; fetch 3 unfetched leads; 2 complaint searches with counts; T1 note under claims table.

## Fix log
- 2026-12-01: Required fixes 1–14 and optional items (plan gates, C15 widening, C9 note, T1 note) applied by the orchestrator. Added material in PATTERN_LIBRARY for fixes 12–13 is judgment (L) derived from existing claims, AG-6/AG-7/AG-11 findings and PERSONAS.md; no new web evidence. Unfetched leads and complaint-count searches deferred to P4b gap list.
