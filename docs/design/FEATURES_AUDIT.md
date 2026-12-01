# FEATURES.md audit (P4b step 2)
> Purpose: independent check of the feature list v1 · Load: cold · Updated: 2026-12-01 · Format: fresh-context reviewer, read-only, no web calls

## Verdict: PASS WITH FIXES
The structure was sound and D79 was mostly respected. The gaps:
- Prompt-injection guardrails GR6–GR12 had no feature.
- No legal sender identity or postal address was collected.
- No booking capture or reminders (J13), and no public page (J1).
- Four rows contradicted guardrails or each other: risk override on SPF/DKIM/DMARC vs GR15; delete vs GR22; low-evidence drafting vs the evidence gate; "not interested" not suppressed.
- The copy-paste fallback bypassed the cap and opt-out capture.
- About 15 tests were not pass/fail.
- Some citations were wrong (R11 superseded, G-code collisions).
The v1 counts line was confirmed: Must 81 · Should 17 · Later 6 = 104.

## Required fixes (40) — summary
1–2 New F-X-09 quarantine, F-X-10 eval/red-team CI. 3 Sender legal identity in tracker + code check. 4 New F-S5-10 booking capture + reminders. 5 New F-S2-13 duplicate detection. 6 Remove risk override (F-S4-07). 7 Delete keeps suppression; per-person DSAR (F-S9-05). 8 Align F-S3-04 with F-S9-03. 9 F-S5-01 suppression, wrong-person ruling (D#), no tool calls, accuracy test. 10 Fallback counts against cap and logs. 11 Cap per mailbox across workspaces, ramp schedule, random spacing. 12 Send path for hosted vs self-host; beta path; no drafts API; tokens encrypted. 13 Numeric bounce/complaint thresholds. 14 Region field and GR32 gates. 15 Suppression checked at research, draft, send. 16 Per-mailbox pause. 17 No LinkedIn or non-public fetching. 18 Per-person data lineage. 19 No number for match or confidence. 20 Split review-health: nudge Must. 21 Define voice check. 22 Reviewer test with seeded set. 23 No invented mutual connections; flag generic lines. 24 One stats rule, one method. 25 Full-lesson condition, account clustering. 26 Canary, rollback, versions, changelog. 27 no_reply event. 28 Qualified-meeting checklist, win/loss, kit version. 29 One slip flag for all. 30 Contact count vs deal size, budget question, checklist not number. 31 Meetings target and account-count settings. 32 Drop delegate or log D#; permissions matrix test. 33 Viewer redaction tests. 34 Bulk cost estimate, first run ≤10, no auto-rerun. 35 README compliance section. 36 Contrast and zoom checks. 37 New Should rows: founder input, other channels, stage artifacts, retention purge, public page, re-engagement. 38 Citation fixes and archetype table. 39 Later rows get "test set at promotion". 40 Recount.

## Recommended priority moves (applied)
Sample workspace → Should · Role pick → Should · ⌘K → Should (sidebar Must) · gap notes merged into evidence card · time estimate → Should (bar Must) · proposed slots → Should (booking link Must) · kits for pilot onward → Should · "say this" merged into kit · adjustable idle limits → Should (single slip flag Must) · three-state comparisons → Should (ranges Must) · improvement proposals → Should · notification toggles → Should · F-X-06 and F-X-08 removed (to review checklist and P4c) · self-host → Should for P7 (Must for P8) · edit-rate nudge → Must.
Not applied: moving agency workspaces to Should. The P7 beta recruits every archetype A–H (ROADMAP), so F stays Must.

## Fix log
- 2026-12-01: all 40 required fixes applied in FEATURES.md v2; optional items applied: "AI can be wrong" note, Send/Fix/Skip labels, "why this wording", plain-language mode, coaching notes, owner filter, HAX G12 strip, thin-archetype note. Thompson sampling and multiple mailboxes per workspace logged as optional later.
- Rulings recorded as D80: wrong person = one approved ask-for-owner reply, then suppress; "not interested" = suppress; no send delegate (Owner only; agency client founder as Guest); beta runs hosted Phase A (gmail.send only); stats display uses the AG-5 Beta-Binomial posterior.
- New counts: Must 78 · Should 29 · Later 6 = 113 rows.
