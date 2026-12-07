# Hardening backlog
> Purpose: rare or extreme cases moved out of the build prompts in lean build mode (Alicia, 2026-12-07). Nothing here is deleted; it is prioritized after beta from real bugs. Each section is owned by the rewrite batch that created it. Tier 1 safeguards are never moved here. How to add (D200): a new section per rewrite batch, one bullet per cut item, `- <the case, one line> (was: where in the old prompt)`.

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
