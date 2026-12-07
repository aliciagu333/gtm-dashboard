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

## BP-28 to BP-33 (lean/bp-28-33)
Tests-ahead tests for these prompts that cover only Tier 2 behaviour are Tier 2 hardening: keep them if already passing, do not finish unfinished ones.

### BP-28 learning extras
- Rollback during a canary beyond the single breach test; Owner answering on day 8; approval while the regression runner is over the cost cap; variant with no data on every screen.
### BP-29 extras, self-host, purge
- Saved view naming a filter that no longer exists; self-hoster without a custom domain edge cases; laptop closed for a month (purge catch-up); engaged person first collected 13 months ago (kept) beyond the acceptance test.
### BP-30 data APIs, recording, rehearsal
- 2-hour transcript over the cost cap; audio file when storage is full; transcript with extra attendees; rehearsal at thin history and at the 20-turn cap beyond the main test.
### BP-31 company sign-in, verification
- Alias-domain account joining a domain-restricted workspace; Workspace account with no `hd` beyond the main test; Google asking for changes after submission; planted extra store variants.
### BP-32 shared workspaces 1
- Member removed mid-session; role changed while a form is open; Owner away across a weekend; Viewer with redaction off; 50,000-op stress beyond spike gate (e).
### BP-33 agency workspaces
- 30 real client workspaces memory profile while switching; guest signing in with a different Google account beyond the ignored-decision test; guest rejecting after partial approval; agency member removed from one client only; disputed usage line edge cases.
