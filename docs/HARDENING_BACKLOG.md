# Hardening backlog
> Purpose: rare, extreme or "be ambitious" cases moved out of build prompts by lean build mode (D200); fixed after beta from real bugs · Load: cold · Updated: 2026-12-07 · Decisions: D200

Nothing here is deleted work: each item was cut from a build prompt so the prompt stays small. After beta, pick items by what real founders actually hit (QA bugs S1/S2/S3, D198), not by order. Tier 1 safety rules are never moved here (D200).

How to add: each prompt-rewrite thread edits only its own section, one bullet per moved item: `- BP-NN: <the case, in one line> (was: <where in the old prompt>)`.

## Batch BP-06 to BP-09

## Batch BP-10 to BP-12b

## Batch BP-13 to BP-15
- BP-13: an opt-out arriving between reservation and hand-off (was: BP-13 scope "Be ambitious", covered by GC-B6/EM-39 re-tests elsewhere)
- BP-13: a bounce for a message sent from another device (was: BP-13 "Be ambitious")
- BP-13: an opt-out made after the latest backup, followed by a restore, combined with other failures (the plain case stays an acceptance test) (was: BP-13 "Be ambitious")
- BP-13: a wrong-person reply on a shared domain (was: BP-13 "Be ambitious")
- BP-13b: combined-failure drills: Safari purge while a send session was open; corrupt newest backup plus an opt-out in between (was: BP-13b "Be ambitious")
- BP-14: LinkedIn layout change breaking the extension's focused-box detection; extension installed but notice not accepted (covered by the "Paste for me" error cell); an opt-out arriving while the list is open on a second tab (was: BP-14 "Be ambitious"; the stale-tab Copy refusal stays an acceptance test)
- BP-15: a reply forwarded by a colleague; a one-word "stop" in other languages beyond the ≥8 non-English set; an auto-reply that quotes the email in an unusual encoding; two replies in a minute; a model outage mid-triage beyond the AI-70 re-test (was: BP-15 "Be ambitious")
- BP-15: growing the labelled reply set past the tests-ahead 120 (e.g. Alicia's private anonymized set) (was: BP-15 context, optional)
- Tests-ahead branches now partly Tier 2 hardening (D197, D200): BP-14 `UI-14`, `bp-14-list.test.ts` and the layout parts of `tests/e2e/bp-14-linkedin.spec.ts`; BP-15 `UI-33`, `UI-40`, `UI-53`, `UI-93` bug tests and the card-layout parts of `tests/e2e/bp-15-replies.spec.ts`; BP-13 `UI-13`, `SEC-14`/`EM-59`/`JOB-40` re-tests stay (Tier 1). Keep them if already passing; do not extend them.

## Batch BP-16 to BP-20

## Batch BP-23 to BP-27

## Batch BP-28 to BP-33
