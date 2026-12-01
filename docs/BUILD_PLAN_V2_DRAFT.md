# Build plan v2 (draft for approval): the $0 browser-first website
> Purpose: the prompt map re-cut for D118 (approved M79) — backbone first, thin slice, then features — with every F- and GC- ID kept · Load: warm · Updated: 2026-12-01 · Status: approved (M80 "go for it"); the map now lives in BUILD_PLAN.md; prompts being rewritten in batches

## What changed from v1
- **Removed infrastructure:** hosted database, server auth, Vault, Trigger.dev, Vercel, Unipile, Postmark, ZeroBounce, Sentry, Langfuse, Better Stack (D118). Their 111 bug-register rows become "not applicable" with replacements; ~35 browser rows are added (ARCHITECTURE_V2_INTEGRITY §10).
- **New or re-scoped prompts:** BP-01a (browser database), BP-01b (Google sign-in + Drive backup), BP-03e (Gmail core, from BP-11a/12a), BP-09b (static-site ops), BP-11 (BP-11a + BP-11b merged), BP-13b (data-safety drills).
- **Moved later:** shared workspaces (teams, Viewer, agencies) need multi-person sync, so BP-21/BP-22 become BP-32/BP-33 in a new wave P6d after a design spike. Nothing is dropped (R34).
- **Re-homed guardrails:** GC-B6 (send once) → BP-03e; GC-A8 (Owner's own mailbox) → BP-11; GC-G4 restated for the browser (each founder's data isolated by design; tokens never stored; 12-month purge).
- **Feature notes:** F-S1-02 "Someone else approves" path waits for BP-32 (v1 is one founder); F-S4-18 optional fill extension ships as a free download, not via the paid Chrome Web Store; F-S8-11 SSO/residency is largely met by Google sign-in and on-device data; F-S9-06 Google verification becomes the path past 100 founders; F-S9-07 agency billing stays off until a spend is approved (R37).

## Milestones (Alicia's order: research → map → backbone → see)
- **A. Backbone** = BP-00a … BP-03e. Gate: from the website address, a new founder signs in with Google, gets a saved and Drive-backed-up workspace, the AI answers with their key under a hard cap, and a test email to Alicia's own address is sent once and its reply is flagged within 60 s. Alicia's accounts show $0 and no card.
- **B. Thin slice** = through BP-12b. Gate: set up → research one real company → draft → approve → send to own address → reply caught → account stops, on Chromium and Safari.
- **C. Core complete** = through BP-23 (P6a). **D. Complete** = P6b, P6c. **E. Shared workspaces** = P6d.

## Prompt map (run order)
| BP | Wave | What it builds | Features | Guardrails | Alicia's human task |
|---|---|---|---|---|---|
| BP-00a | P6a | Build rails for a browser app: tests-first lock, verification ladder, Playwright on Chromium/WebKit/Firefox, control inventory, fake Gmail/Drive/Anthropic, CSP + static-export checks, supply chain | – | – | GitHub protections |
| BP-01a | P6a | Browser database: PGlite in a worker, multi-tab leader, migrations + upgrade fixtures, core tables, audit log, persistent-storage request, storage health | – | GC-G4, GC-I1 | – |
| BP-01b | P6a | Google sign-in, Drive backup/restore/verify, sending lock, action wrapper, "Where your data lives" | F-S1-01 | – | Google Cloud project (no billing) + OAuth client |
| BP-02 | P6a | App shell + design system components; installable app + safe update flow | F-S1-11 (Must), F-X-01, F-X-02, F-X-03, F-X-04, F-X-05, F-X-11, F-X-12, F-X-13 | – | – |
| BP-03a | P6a | AI platform 1: founder's own key (BYOK), model client and registry, local run log, local job queue + heartbeats, agent questions, rate limits, batches | F-X-07 | – | Alicia's Anthropic Console org linked to Max credits (no card, no auto-reload) |
| BP-03d | P6a | Agent platform 2: cost reservation, caps, cost meter, bulk estimate, daily cap per founder | F-S9-02 | GC-G3 | – |
| BP-03b | P6a | Agent platform 3: research through Claude web search/fetch, sources and evidence tables, quote check | – | GC-G1, GC-F4 | – |
| BP-03c | P6a | Agent platform 4: quarantined extractor, red-team starter set, public-signal fetchers | F-S2-11, F-X-09 | GC-G2 | – |
| BP-03e | P6a | Gmail core: send with our Message-ID, outbox + Sent reconcile, reply checks every 60 s, capture health, send sessions, optional Reply watcher (Apps Script), DNS-over-HTTPS helper | F-S4-02, F-S5-12 | GC-J1, GC-B6 | Alicia's test Gmail for the mail sink |
| BP-04a | P6a | Onboarding 1: setup wizard, who approves, invites and join, data notice, your company | F-S1-02, F-S1-04, F-S1-08 | – | – |
| BP-04b | P6a | Onboarding 2: stage, sales cycle and pace, stage defaults and switch, plain-language mode, agent card, blockers | F-S1-05, F-S1-07, F-S1-13, F-S9-09 | – | – |
| BP-05a | P6a | Research engine: step 0, stage rubric and criterion checks, account researcher and criteria verifier, tiers, dedupe, recontact rule | F-S2-13, F-S2-16, F-S2-18, F-S2-20 | GC-J3, GC-C5 | – |
| BP-05b | P6a | Accounts screens: segment board, account list, ranking explained in words, bulk research start | F-S2-01, F-S2-02, F-S2-03 | – | – |
| BP-06 | P6a | Account page, people finder, evidence cards, email verification | F-S2-04, F-S2-05 (Must), F-S2-06, F-S2-07, F-S2-09, F-S2-22 | – | – |
| BP-07 | P6a | Voice, writer, draft rules, sources in drafts, reviewer agent | F-S3-01, F-S3-02, F-S3-03, F-S3-04, F-S3-14, F-S9-03 | GC-F1 | – |
| BP-08 | P6a | Daily review queue (deck, verdicts, edit, time-budget sizing, stage variants) | F-S1-10, F-S3-06, F-S3-07, F-S3-08 (Must), F-S3-09, F-S3-10, F-S3-13a, F-S3-19 | – | – |
| BP-09 | P6a | Owner approval: sequence approval, bulk approve, holds, propose, Undo | F-S3-11, F-S3-15, F-S3-17, F-S3-18 | GC-A1, GC-A2, GC-A4, GC-A5, GC-A6, GC-A9 | – |
| BP-09b | P6a | Ops for a static site: free hosting (staging + production), OAuth clients per environment, security headers, "Report a problem", privacy page, Search Console | – | – | Cloudflare account (free, no card) |
| BP-10 | P6a | First value end to end + 20-company benchmark | F-S1-06 | – | – |
| BP-11 | P6a | Inbox step, manual path, unsubscribe by email link, domain checks (DNS-over-HTTPS), legal identity, setup tracker, region | F-S4-01 (Must), F-S4-07, F-S4-08, F-S4-09 | GC-E3, GC-F2, GC-F3, GC-D6, GC-A8 | – |
| BP-12a | P6a | Send gate: canSend, counters, ramp, one sending device, domain guards | F-S4-04, F-S4-19 | GC-A7, GC-B1, GC-B2, GC-B3, GC-B4, GC-J5 | – |
| BP-12b | P6a | Scheduling while the app is open, sequences, message builder and threading, pause, kill switch, send confirmation | F-S4-03, F-S4-10, F-S4-13, F-S4-15 | GC-B5, GC-I2 | – |
| BP-13 | P6a | Opt-out, suppression, health guard, bounces (per founder) | F-S4-05, F-S4-06, F-S4-11, F-S4-16 | GC-D1, GC-D2, GC-D3, GC-D4, GC-D5, GC-D7, GC-E1, GC-E2, GC-C3 | – |
| BP-13b | P6a | Data-safety drills: Safari purge, restore, backup verification, quota full, opt-outs survive restore | – | – | – |
| BP-14 | P6a | LinkedIn helper (copy and open; optional fill extension) | F-S4-12, F-S4-18 | GC-H1, GC-H2, GC-J2 | – |
| BP-15 | P6a | Reply triage, reply cards, suggested replies, alerts | F-S5-01, F-S5-02, F-S5-03, F-S5-13 | GC-A3, GC-C1, GC-C2, GC-C4, GC-J4, GC-J6 | – |
| BP-16 | P6a | Booking link + booking capture from confirmation emails | F-S5-04 (Must), F-S5-10 | – | – |
| BP-17 | P6a | Meeting kits (discovery, demo), prep timing, after-call card, commitment ladder | F-S6-01 (Must), F-S6-03, F-S6-04, F-S6-06, F-S6-14 | – | – |
| BP-18 | P6a | Pipeline board, slip flag, proof library | F-S6-07, F-S6-08 (Must), F-S6-15 | – | – |
| BP-19 | P6a | Event log, stats rule, lessons + thresholds, north star, stage rules | F-S7-01, F-S7-02, F-S7-03, F-S7-05, F-S7-09, F-S7-11, F-S7-12 | – | – |
| BP-20 | P6a | LLM judges + eval and red-team suite in CI (eval sets) | F-S7-10, F-X-10 | – | – |
| BP-23 | P6a | Notifications (in-app, email to self) + data rights (export, delete: device + Drive) | F-S9-04 (Must), F-S9-05 | – | – |
| BP-24 | P6b | Onboarding and review extras | F-S1-03, F-S1-09, F-S1-11 (Should: ⌘K and ? sheet), F-S1-12, F-S1-14, F-S3-05, F-S3-08 (Should: time estimate), F-S3-12, F-S3-13b, F-S3-16 | – | – |
| BP-25 | P6b | Research extras: snooze, follow, founder input, account universe, champion graph, disconfirming evidence | F-S2-05 (Should: buying-group view), F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21 | – | – |
| BP-26 | P6b | Sending and reply extras: Outlook, other channels, bulk region, slots, not-now, OOO, no-show, referral, agency hiding, re-engage | F-S4-01 (Should: Outlook), F-S4-14, F-S4-17, F-S5-04 (Should: proposed slots), F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-09, F-S5-11 | – | – |
| BP-27 | P6b | Kit and pipeline extras: later-stage kits, enterprise packs, slip editing, artifacts, ask the kit, win/loss, stage patterns | F-S6-01 (Should: later stages), F-S6-05, F-S6-08 (Should: editing), F-S6-11, F-S6-12, F-S6-16, F-S6-17 | – | – |
| BP-28 | P6b | Learning extras: three-state comparisons, improvement proposals, What changed badge, variant detail | F-S7-04, F-S7-06, F-S7-07, F-S7-08 | – | – |
| BP-29 | P6b | Team and open-source extras: hand-off, saved views, coaching, sharing levels, Owner recovery, self-host, notification toggles, retention purge | F-S8-07b, F-S8-08, F-S8-12, F-S8-14, F-S8-15b, F-S9-01, F-S9-04 (Should: per-type toggles), F-S9-08 | – | – |
| BP-30 | P6c | Later: own data APIs, call recording, rehearsal mode | F-S2-12, F-S6-10, F-S6-13 | – | – |
| BP-31 | P6c | Later: compliance review, SSO + residency, hosted Phase B, agency billing | F-S8-09, F-S8-11, F-S9-06, F-S9-07 | – | – |
| BP-32 | P6d | Shared workspaces 1 (was BP-21): design spike for multi-person sync through a shared Drive file, then roles, Viewer, ownership, Owner away, audit export | F-S8-01, F-S8-02, F-S8-05, F-S8-06, F-S8-07a, F-S8-15a, F-S8-17, F-S8-18 | GC-A10 | – |
| BP-33 | P6d | Shared workspaces 2 (was BP-22): agency client workspaces, isolation, sign-off, client report, cross-client list | F-S8-03, F-S8-04, F-S8-10, F-S8-13, F-S8-16 | – | – |

## Alicia's accounts in total (all free, no card)
GitHub (done), Google Cloud project for sign-in (no billing account), Anthropic Console organization linked to her Max plan credits (no card, no auto-reload), Cloudflare (free hosting), and a test Gmail address for safe sending tests.
