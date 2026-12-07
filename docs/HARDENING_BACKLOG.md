# Hardening backlog
> Purpose: rare, extreme or "be ambitious" cases moved out of build prompts by lean build mode (D200); fixed after beta from real bugs · Load: cold · Updated: 2026-12-07 · Decisions: D200

Nothing here is deleted work: each item was cut from a build prompt so the prompt stays small. After beta, pick items by what real founders actually hit (QA bugs S1/S2/S3, D198), not by order. Tier 1 safety rules are never moved here (D200).

How to add: each prompt-rewrite thread edits only its own section, one bullet per moved item: `- BP-NN: <the case, in one line> (was: <where in the old prompt>)`.

## Batch BP-06 to BP-09

## Batch BP-10 to BP-12b

## Batch BP-13 to BP-15

## Batch BP-16 to BP-20
- BP-16: a booking reschedule that crosses a daylight-saving change (was: "Be ambitious" line, scope)
- BP-16: a booking made by a colleague of the prospect (was: "Be ambitious" line, scope)
- BP-16: a booking email that lands in Spam (was: "Be ambitious" line, scope)
- BP-16: booking tools other than Calendly and Cal.com (was: scope, "other tools allowed")
- BP-17: a meeting with five attendees; a prospect with no public news beyond the "partial" label (was: "Be ambitious" line)
- BP-17: design-partner terms editor (PARTNER.terms.edit) and needs extracted by the AI and the founder independently, then merged (was: scope, commitment ladder)
- BP-18: a deal moved backwards; a close date moved twice (was: "Be ambitious" line)
- BP-19: the "Your numbers" panel after about 200 accounts or 10 opportunities (was: scope, stage decision rules)
- BP-19: one big-swing variable per test enforcement; intervals clustered by account; the ~750-per-arm "Directional" rule (was: scope, lesson thresholds F-S7-05/12)
- BP-19: a founder who never answers beyond the 7-day canary rule; one huge segment (was: "Be ambitious" line)
- BP-20: pairwise judge result with A and B swapped (AI-51); judges re-validated after a model update (AI-52); repeated-run tolerance bands (AI-54); same-ID drift by comparing hand-run weekly results (AI-13) (was: acceptance tests and bug_guards; the register rows are Tier 2)
- BP-20: a model ID retired overnight; a prompt change that helps one stage and hurts another; a judge that drifts after an update; a test set with only easy cases beyond the should / should-not rule (was: "Be ambitious" line)
- Tests-ahead branches tests-ahead/bp-16..bp-20: tests for the Tier 2 items above (BP-16 invitation suggestion and booking-link-in-draft, BP-17 kits/outcome/ladder, BP-18 pipeline, BP-19 stats/loop display and north star, BP-20 judge, set and gate checks other than red-team, cassette, budget) are Tier 2 and may be trimmed by the builder; passing ones stay. Tier 1 tests (JOB-20/23/24/25/26/29, EM-66, GC-C3, LG-1…LG-9, SEC-35, DB-63, AI-35, AI-55, AI-56, AI-58, R37 budget) stay unchanged.

## Batch BP-23 to BP-27

## Batch BP-28 to BP-33
