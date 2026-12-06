# Status
> Purpose: where the project is right now · Load: hot · Updated: 2026-12-06 · Format: STANDARDS.md §1

Phase: P6 build, browser-first $0 website (R37, D118). Product, not hackathon (R33)
Now: BP-03e (Gmail core) built on `bp-03e` as the second builder lane (D331) — send with our own Message-ID through an outbox (queued → sending → sent / not sent / couldn't confirm), Sent reconcile by Message-ID, reply checks every 60 s with Inbox + Spam (D332), capture health in words, send sessions (Start / Keep sending), optional Reply watcher via Apps Script labels (D164, D334), DNS-over-HTTPS domain check, Settings → Sending screen. Main line: BP-03d.
Next: main line BP-03d → BP-03b → BP-03c, then BP-04a (per BUILD_PLAN order).
Blockers: none.
Human tasks (Alicia): add Console org + key on localhost when first using AI (BP-03a step 2, not a build blocker — build runs against fakes). Sign-in step-2 confirmed. Gmail live check (issue #15): connect aliciagu333+gtmtest@gmail.com and install the Reply watcher once, at the end; not a build blocker.
Redirects this phase: 0
Open asks: see ASK_LEDGER.md (status pending/in-progress)
