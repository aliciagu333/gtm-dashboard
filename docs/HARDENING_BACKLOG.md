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

## BP-23 (notifications, data rights)
- A 2 GB export on a low-memory laptop (Firefox/WebKit chunked build, memory ceiling). Tier 1 (data).
- Erasure requested while a send for that person is scheduled (cancel the step, then erase). Tier 1.
- Erasure request for someone who also unsubscribed (suppression kept and stated is a Must test; the combined timing cases are here). Tier 1.
- Restore from a backup made before an erasure, on every engine and on a second device (basic replay is Must; matrix here). Tier 1.
- Workspace deletion while a second tab is open and a backup is mid-upload. Tier 1.

## BP-24 (onboarding, review extras)
- Clearing sample data while a real research run is going. Tier 2.
- A tip whose source went dead between releases (the `hidden` flag is Must; automated weekly check is here). Tier 2.
- ⌘K menu on a 320 px screen. Tier 2.
- Highlights on very short drafts (under about 20 words). Tier 2.
- Real E8 run: Alicia's 50 edited drafts (needs-alicia, does not block).

## BP-25 (research extras)
- Source registry outage mid-refresh at 50,000 rows (partial results kept is Must; retry matrix here). Tier 2.
- A 50,000-row CSV with formula cells at full scale on WebKit (cap, off-main-thread parse and neutralising are Must). Tier 1 for the neutralising.
- Two champions moving to the same company at once from different sources (one account, two moves is Must; race ordering here). Tier 2.
- Waitlist row already suppressed inside a bulk import with mixed kinds. Tier 1.

## BP-26 (sending, reply extras)
- Outlook tenant with admin-approval or conditional-access errors beyond the plain message and manual path. Tier 1.
- Delta link expiry combined with a partial Sent Items scan. Tier 1.
- Not-now reply followed a week later by a funding round (the signal-only rule is Must; interplay with the 30–45 day window and the 90-day rule is here). Tier 1.
- Referral to someone already suppressed, with the founder overriding. Tier 1.
- A no-show found at 3 am while the app was closed, several at once. Tier 2.
- Region change on a person with approved steps across many sequences at once. Tier 1.

## BP-27 (kits, pipeline extras)
- A question the sources cannot answer on a very sparse kit (the "can't answer" line is Must). Tier 2.
- A deal that skips kit stages entirely (pattern tracker input). Tier 2.
- A win/loss call skipped repeatedly, and a laptop closed well past day 30 across several deals. Tier 2.
- Enterprise pack for a seller with no history yet. Tier 2.
- Slip threshold edited to an invalid value through a stale tab. Tier 2.

## Tests-ahead branches affected (hashes in docs/build-log and project memory)
The tests-ahead branches written before lean mode (bp-23 3f87547, bp-24 a279c9f, bp-25 c8d7b26, bp-26 d26e19e, bp-27 fd664bc) keep every Tier 1 test. Builders drop these as Tier 2, writing them with the code or leaving them out:
- BP-24: all tests except sample-mode labelling/clear, refusal and data exclusion, and the footer/privacy link. E8 highlight test stays as a fixture-based Tier 2 test.
- BP-25: snooze/follow timing, buying-group, champion graph, universe-at-scale Accounts budget, cost-report and rate-limit pacing tests (the cost cap, the database approval guard, import suppression and export/erase coverage stay Tier 1).
- BP-26: other-channel checklists, proposed slots (DST), no-show, referral top-priority tests; the body-change approval void, delegate-not-created, Disconnect Outlook stay Tier 1. Outlook adapter, CSP/SEC-50, bulk region, not-now/re-engage gates, suppressed referral and delegate stay Tier 1.
- BP-27: kit sections, artifacts links, slip-editing, win/loss timing and stage-pattern tests (ask-the-kit cost cap and no-send-tool, lookalike suppression stay Tier 1).
- BP-23: all tests stay Tier 1.
