# BP-19: Learning loop: event log, stats rule, lessons, north star, stage decision rules
Serves: R5, R6, R22, R35 | Decisions: D79, D81, D87, D99, D100, D115, D118, D200, D541–D545 | Phase: P6 | Depends on: BP-18 (merged)
Recommended effort: medium (the learning guardrails LG-1…LG-9, canary/rollback and the self-only weekly email are Tier 1; stats, lessons UI and the north-star tile are Tier 2)
Status: lean rewrite (D200, D546). Rare cases moved to docs/HARDENING_BACKLOG.md "Batch BP-16 to BP-20".

<objective>
Every week the founder gets an honest, plain-words account of what worked, how sure we are, and one suggested change they can keep or undo; the agents improve only through changes the founder approved.

</objective>

Feature IDs covered: F-S7-01, F-S7-02, F-S7-03, F-S7-05, F-S7-09, F-S7-11, F-S7-12. Guardrail IDs enforced: none from GUARDRAILS_CODE (LEARNING LG-1…LG-9 are tested here).

<bug_guards>
Run `python3 scripts/bugs_for.py BP-19`. Tier 1 rows (tests before code): DB-63, SEC-35; re-tests DB-41, AI-68, SEC-34, SEC-33, EM-58. UI-70 and UI-74 are Tier 2 (reviewer checklist, no test).
</bug_guards>

## Tier 1 rules this touches (verbatim, from docs/spec/LEARNING.md)
- LG-1 Learning never raises volume; it only reallocates within the caps (GC-B1–B4). No lesson may change a cap, ramp, window, threshold, gate or the bulk-approve bar (the policy layer refuses these fields).
- LG-2 Auto-replies, OOO, bounces and opt-outs are never message-quality signals; learning counts positive human replies, meetings, commitments, qualified opportunities and wins only. LG-3 No learning from LinkedIn-derived data or untrusted free text.
- LG-4 No self-applied change: the proposer is not the applier; one change per bucket per cycle, Owner approval, canary ≤20%. LG-5 Auto-rollback on bounces >1%, complaints ≥0.1%, Owner reject rate +15 points, or P(worse) ≥0.9.
- LG-6 "No reply" is not evidence against a message until about 50 in the segment and deliverability is clean. LG-7 Skip reasons teach targeting; non-Owner edits never count as Owner preference. LG-8 A long run of 100% approvals with zero edits prompts a spot-check. LG-9 Suppressed people are never retargeted or used as lookalike seeds.
- Every rate shows its count and denominator; small samples say "Too early to tell" or "Directional". The weekly email goes only to the signed-in founder's own address (D116), counts and structured fields only. Complaints come from BP-13's spam-like-reply signal (GC-E2), and "no data" is never read as 0%.
- SEC-35: repeated denied actions, Google or Gmail connect/disconnect, export, restore and send-lock moves are audited and raise an in-app and browser notification through BP-09's channel. DB-63: period boundaries are half-open (no midnight double count).
- v1 has one founder per workspace (D118): every control is the Owner's.

<acceptance_tests>
## Must work
Tier 1 (tests first, commit hash recorded in docs/build-log/BP-19.md; one refusal test per LG rule):
1. Every event has source, version and timestamp; auto-replies, bounces, opt-outs and LinkedIn data never count toward message quality (LG-2, LG-3).
2. A lesson that would raise volume or change a cap, window, gate or the bulk-approve bar is refused and logged (LG-1). A suppressed person is never a lookalike seed (LG-9).
3. A proposed change waits for the Owner's Keep, runs at canary ≤20%, and rolls back by itself if bounces >1%, complaints reach 0.1%, the reject rate rises 15 points, or P(worse) ≥0.9; the Owner is told (LG-4, LG-5).
4. The weekly email recipient is the signed-in founder and contains counts and structured fields only (D116).
5. The SEC-35 audit-and-notify rule and DB-63 boundary rule (bug register rows, tests before code).
5a. A comparison below P 0.90 or below 40 per arm cannot be applied; at P 0.95 with a pre-registered comparison or a second-segment replication it can be offered as a lesson (F-S7-05; it gates what LG-4 may apply).
5b. "No reply" does not count against a message below about 50 in the segment or with deliverability not clean (LG-6); non-Owner edits never count as Owner preference (LG-7); a long run of 100% approvals with zero edits prompts a spot-check (LG-8).
Tier 2 (with the code):
6. Display at n = 19, 20, 99, 100: counts + "Too early to tell", counts + range, counts + range, % + range (F-S7-03). A lesson shows n, period, metric and label (Too early / Directional / Lesson), and "our estimate" where judgment-based.
8. The allocator with three skeletons gives each arm ≥10% (30% floor split three ways) and `sequences.arm_prob` equals the probability used; pre-seed offers one arm.
9. App closed over Friday, opened Monday → the week's lessons are written once; a second tab never writes them again.
10. Seed at 200 accounts with fewer than 2 meetings per 100 → "Change segment or angle, not wording" fires, labelled with its source, after deliverability is checked; an edited threshold applies from next Monday.
11. The north-star tile never shows a rate without its count; "View as table" works.

</acceptance_tests>

## What to build
- Migrations: `lessons`, `lesson_decisions` (statement, n, period, metric, verdict, is_judgment; Keep/Undo), `stage_rules.effective_from`; `sequences.skeleton_id`, `arm_prob`, `canary` (D541); constraints and an upgrade fixture. `events` is BP-06's and `stage_rules` BP-04b's.
- Stats (LEARNING §3): Beta-Binomial with weak benchmark priors; tiers n <20 or <5 events, 20–99, ≥100; three-state comparison words.
- Thompson-sampling allocation of stage skeletons A/B/C with a 30% uniform floor; BP-07's skeleton pick becomes `chooseSkeleton()`; every sequence still Owner-approved. Weekly jobs run in the browser keyed by week (idempotent), the email only while the app is open (D542).
- Last week card (Friday to Monday) and weekly email: "Did last week's change work?", up to 3 lessons, this week's plan as one structured sentence linking to Today (D544); Keep / Undo; no answer in 7 days keeps the change at canary size.
- Stage decision-rule engine (STAGE_PLAYBOOKS §7) reading BP-04b's editor (RULE.threshold.edit, D543); prompts on Accounts and in the email, each with its source or "our estimate".
- North-star tile (F-S7-09): qualified meetings held per accounts contacted (commitments at pre-seed), then deals; target and account-count settings. Lessons tab on Accounts replacing BP-05b's placeholder; ranking hook adjusted only by kept lessons.
- Controls LESSON.keep, LESSON.undo, RULE.prompt.act (Tier 1: they apply changes; contract row + e2e screen and database); RULE.threshold.edit stays Tier 1 for locked guardrail fields; NORTH.settings, NORTH.table, LESSONS.tab register as `"tier": 2` (D546). Extend the founder-journey e2e with "Last week card → Keep".

## Out of scope
Judges and evals (BP-20); slip thresholds (BP-27); improvement proposals, variant detail views, "What changed" badges (BP-28); the "Your numbers" panel, one-big-swing-variable enforcement, account-clustered intervals, the ~750-per-arm Directional rule, and a founder who never answers beyond the 7-day rule (backlog).

<checks>
## Checks
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR (paste command and output); `python3 scripts/bugs_for.py BP-19 --check`. CI runs the 3-browser e2e.

</checks>

## When done
Reviewer agent (full on the Tier 1 parts, light on Tier 2) → docs/build-log/BP-19.md (tests-first hash, start and merge time) → docs/build_queue.json → a line in docs/BUILD_LESSONS.md if useful.

<on_failure>
If a test or rail is wrong, fix it with evidence and record a D# (D140); never weaken a safety rule.
</on_failure>
