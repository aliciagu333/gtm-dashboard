# Hardening backlog
> Purpose: rare or extreme cases moved out of the build prompts in lean build mode (Alicia, 2026-12-07). Nothing here is deleted; it is prioritized after beta from real bugs. Each section is owned by the rewrite batch that created it. Tier 1 safeguards are never moved here.

## BP-10 first value (D439)
- A founder who switches stage right after first value: re-rank or re-check shown accounts and leave no stale reason on screen (D170).
- Slow sites, a services company, a very large site.

## BP-11 inbox, domain, legal, region (D449)
- Registrar-specific fix steps and "send these steps to whoever set up your website" tailoring.
- Separate-domain advice and the 14–28-day warm-up task.
- "Test not received in 5 minutes" guidance for the DKIM test mail.
- Sending-alias edge cases beyond the verified-alias check.

## BP-12a send gate (D459)
- A pause arriving between reservation and the Gmail call, and a backup going stale mid-session, beyond the tests 9-10 coverage.
- Nothing from EM-03/04/17/18: they are Tier 1 home rows and stay tested.

## BP-12b scheduler and pause (D469)
- Half-hour-offset time zones beyond the DST property test.
- A reply arriving one second before hand-off; an app update during a send session.
- Holiday calendars beyond Mon–Fri.

## Batch BP-13 to BP-15
- BP-13: an opt-out arriving between reservation and hand-off (was: BP-13 scope "Be ambitious", covered by GC-B6/EM-39 re-tests elsewhere)
- BP-13: a bounce for a message sent from another device (was: BP-13 "Be ambitious")
- BP-13: an opt-out made after the latest backup, followed by a restore, combined with other failures (the plain case stays an acceptance test) (was: BP-13 "Be ambitious")
- BP-13: a wrong-person reply on a shared domain (was: BP-13 "Be ambitious")
- BP-13b: combined-failure drills: Safari purge while a send session was open; corrupt newest backup plus an opt-out in between (was: BP-13b "Be ambitious")
- BP-14: LinkedIn layout change breaking the extension's focused-box detection; extension installed but notice not accepted (covered by the "Paste for me" error cell); an opt-out arriving while the list is open on a second tab (was: BP-14 "Be ambitious"; the stale-tab Copy refusal stays an acceptance test)
- BP-15: a reply forwarded by a colleague; a one-word "stop" in other languages beyond the ≥8 non-English set; an auto-reply that quotes the email in an unusual encoding; two replies in a minute; a model outage mid-triage beyond the AI-70 re-test (was: BP-15 "Be ambitious")
- BP-15: growing the labelled reply set past 120 (e.g. Alicia's private anonymized set) (was: BP-15 context, optional)
- Tests-ahead branches now partly Tier 2 hardening (D197, D200): BP-14 `UI-14`, `bp-14-list.test.ts` and the layout parts of `tests/e2e/bp-14-linkedin.spec.ts`; BP-15 `UI-40` (its only Tier 2 row) and the card-layout parts of `tests/e2e/bp-15-replies.spec.ts`; BP-13 `UI-13`, `SEC-14`/`EM-59`/`JOB-40` re-tests stay (Tier 1). Keep them if already passing; do not extend them.

