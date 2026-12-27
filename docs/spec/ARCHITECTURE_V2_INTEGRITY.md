# Architecture v2 integrity check: the $0 browser-first website
> Purpose: every detail the browser-first design (FOUNDATION_ZERO_COST.md, D118) must get right so founders' data is remembered, saved and trustworthy, and so the existing specs, guardrails and rails still hold · Load: warm · Updated: 2026-12-01 · Asks: M77

Status: approved by Alicia (M79) with D118. Facts checked on the web 2026-12-01 (sources at the end). "Our rule" marks Claude's design choices.

## 0. The four promises and how each is kept
| Promise | Kept by |
|---|---|
| **It remembers** | Data lives in a real database in the browser, asks the browser for persistent storage, and is copied to the founder's own Google Drive; a new or wiped browser restores itself automatically (§2–§3) |
| **It saves** | Every action is one database transaction; "Saved" shows only after commit; a backup goes to Drive within a minute and when the tab hides; each backup is test-restored before it counts (§3) |
| **It can be trusted** | No server of ours ever sees their data; open-source code; strict security headers; nothing sends without the founder's approval; plain "where your data lives" page (§7) |
| **No bugs** | Same rails (tests first, locked tests, verification ladder, control inventory) plus browser-specific tests: every browser engine, storage loss, restore, upgrades, two tabs, two devices, offline, expired Google sign-in, crash mid-send (§11) |

## 1. Things Alicia didn't say that decide whether this works
1. **Safari deletes website data after 7 days of not visiting** (unless installed to the Home Screen). So the Drive backup is not optional: setup requires Google sign-in with backup before any real work, and every launch checks "is local data missing or older than the backup?" and restores.
2. **Google's browser sign-in lasts about an hour and can only be renewed by a click.** No refresh tokens in the browser. So sending runs in a "send session": the founder clicks once, due emails go out over the next ~55 minutes, then a "Keep sending" button appears. Nothing ever sends without a fresh click that day (also a safety plus).
3. **The website address can never change once founders use it.** Browser data belongs to one exact address. Pick the final address before the first real founder; a later move is possible only through Drive backup/restore, with a guided "move" screen.
4. **Company Google accounts (Workspace) may block unreviewed apps.** Admins can block apps they haven't trusted, especially for Gmail. Most early founders are their own admin: the app shows a 2-minute guide "Trust this app in your Google Admin". Personal Gmail is unaffected.
5. **Only one device may send.** Laptop + phone both open must never send the same email twice. One device holds a "sending lock" stored in Drive; other devices can review and approve but don't send. Every send also checks Gmail's Sent folder for its own Message-ID first, so a duplicate is impossible even if the lock fails.
6. **Replies must be checked right before each send,** not every 5 minutes on a server. canSend asks Gmail "anything from this person since the last check?" immediately before each email (GC-C1 stays true).
7. **The founder's AI key is not backed up to Drive** (our rule). On a new device they paste it again. A stolen backup can't spend their money.
8. **Google's review needs a domain Alicia owns** to remove the "unverified app" warning and pass 100 founders. The free `*.pages.dev` address works for the first 100; a custom domain (~$10/year) is a future spend for Alicia to approve (R37). Decide before launch because of item 3.
9. **Founders on Max/Team plans get free monthly API credits; others pay Anthropic directly.** The app shows the estimated cost before each research batch and enforces its own daily cap; the founder is told to set a spend limit in their Anthropic Console too.
10. **111 of the 484 bug-register rows are about the server stack we're removing** (Supabase, RLS, Vault, Trigger.dev, Vercel). They become "not applicable" with a replacement row each; about 35 new browser rows are added (§10).

## 2. Where data lives (single source of truth per founder)
- **Primary:** PGlite (Postgres in the browser) stored in IndexedDB (`idb://`), run in a Web Worker so the screen never freezes. Not OPFS (Safari lacks it). Durability: strict (no relaxed mode).
- **Multiple tabs:** PGlite's multi-tab worker elects one leader tab that owns the database; other tabs send their queries to it; if the leader closes, another takes over. Writes only through the leader. Test: two tabs editing the same draft never lose an edit.
- **Persistence request:** on first run and after install, ask `navigator.storage.persist()`; show the result on the "Where your data lives" page. Check `navigator.storage.estimate()` daily; warn at 70% of quota.
- **Schema:** DATA_MODEL tables kept, minus server-only parts: no `workspace_id` row security (one founder per database), no Vault (the AI key is in a separate store, Google tokens only in memory), no cron (local job table). Constraints, triggers and the state machines stay as real Postgres rules.
- **What is NOT stored:** Google access tokens (memory only), full email bodies beyond what the features need (reply text yes; whole inbox no).

## 3. Saving and backup (the "it saves" contract)
1. **Every user action is one transaction** through the action wrapper; the UI shows "Saved" only after commit; on failure it shows the error and keeps the user's input.
2. **Backup to Drive appDataFolder** (hidden app folder in the founder's own Drive; non-sensitive scope `drive.appdata`): a full database dump, compressed, with a checksum and the app/schema version.
   - When: 60 s after the last change, when the tab is hidden/closed (best effort), and on a "Back up now" button.
   - Versions kept: last 20 + one per day for 30 days (our rule). Old ones pruned.
3. **A backup only counts after it is verified:** read back, checksum matched, restored into a throwaway in-memory database, row counts compared. Header shows "Backed up 2 min ago ✓" or a red "Not backed up" with one fix button.
4. **Restore paths:** automatic (new device, wiped browser, Safari purge), manual (pick any version), and "undo a bad update" (pre-upgrade snapshot).
5. **Export any time:** everything to CSV for Google Sheets, and a full backup file to download.
6. **Encryption:** the appDataFolder is readable only by this app and the founder. Optional passphrase encryption for founders who want it, with a clear warning that a lost passphrase means lost data (our rule: off by default).
7. **If Drive is unreachable:** keep working locally, queue the backup, show the status; block sending after 24 h without a verified backup (our rule: protects opt-out records).

## 4. Devices, tabs and offline
- **Sending lock:** a small lock file in appDataFolder (device id, time, renewed every minute while sending). Another device asking to send sees "Sending is on your MacBook. Move it here?"; moving first pulls the latest backup.
- **Two devices editing:** the device that isn't current opens read-only until it pulls the latest backup (our rule: one writer at a time; no merge conflicts to resolve).
- **Offline:** reviewing, editing and approving work offline; research, sending and reply checks wait and say so.
- **Laptop asleep / tab closed:** due emails wait; on next open, overdue ones are re-checked (replies, suppression, staleness, region, working hours) before sending; anything older than its send window rolls to the next working window.

## 5. Gmail, Drive and Google sign-in
- **One Google sign-in** grants: `gmail.send` (sensitive), `gmail.readonly` (restricted), `drive.appdata` (non-sensitive), plus basic profile and email address (D270). Asked step by step with a plain reason each (incremental consent).
- **Token life:** ~1 hour, renewed only by a click. Research and reviewing don't need Google; sending, reply checks and backup do. Backup degrades gracefully (queued) without a token.
- **Reply capture:** on open, then every 60 s while open (D119), and right before each send: Gmail history since the last check, Inbox + Spam, matched by thread and sender (GC-J1 health = last successful check time; stale → sending blocked).
- **Replies flagged as soon as they arrive (M78), with no AI tokens spent on watching:**
  - *App open:* Gmail checked every 60 s (Gmail API is free; no AI involved). A reply instantly turns the account to "Replied", stops its unsent steps and shows a browser notification.
  - *App closed (optional "Reply watcher", recommended):* a small Google Apps Script copied into the founder's own Google account (free, runs on Google's servers while the laptop is closed). Every 2 min (consumer Gmail) or 1 min (Workspace) it finds new replies to threads the app sent (our `X-GTM-Id` header), applies the Gmail label "GTM ▸ Replied", marks them important so the Gmail phone app notifies, and keeps a hidden heartbeat label whose name carries its last run time; the app reads those labels first on next open (labels only: with `gmail.readonly` + `drive.appdata` the app cannot read a file the script writes, and Gmail search cannot match the `X-GTM-Id` header, so the script reads headers itself, D164). Budget: ~720 runs/day × ~2 s ≈ 24 min of Google's 90 min/day trigger allowance on consumer accounts; Gmail reads well under 20,000/day.
  - *AI use:* only once per reply, to sort it (interested / not now / stop…), when the founder next opens the app. Obvious cases (unsubscribe/stop words, auto-replies by header) are sorted by code with zero tokens.
  - *Trade-offs:* 3-minute setup per founder; Google shows "this app isn't verified" for their own script (they approve it); the watcher can flag and notify but can't run AI or send; if Google's daily allowance runs out the watcher pauses until reset and the app still checks before every send; Workspace admins can disable Apps Script.
- **Proof of send:** our own Message-ID on every email; reconcile by searching Sent for it (GC-B6 kept, works across devices).
- **Gmail host:** the adapter calls `https://www.googleapis.com/gmail/v1/…`, which the CSP and the locked SEC-50 test allow; `gmail.googleapis.com` would be blocked (D163).
- **Bookings:** read Cal.com/Calendly confirmation emails from Gmail (no webhooks possible); "Booked" button stays.
- **Bounces:** read bounce messages from the inbox (unchanged in spirit).
- **Domain checks** (SPF, DKIM, DMARC, MX) from the browser via Google's DNS-over-HTTPS JSON API (`dns.google/resolve`).
- **Verification path:** unverified app = warning screen + 100-founder cap. Verification needs: owned domain verified in Search Console, privacy policy, demo video, scope justification. Google asks for a paid security assessment only when restricted data goes through a server; here it stays on the device. Open risk: reply text sent to Anthropic for triage; we disclose it, make triage a visible feature, and Google decides.

## 6. Sending integrity: the guardrails, re-checked in the browser
canSend order (GUARDRAILS_CODE "One gate") is unchanged and runs in the leader tab inside one database transaction, ≤60 s before the Gmail call:
| Check | v1 server design | Browser design |
|---|---|---|
| Kill switch / pause | Database flags | Same flags; plus "sending session" must be open |
| Owner approval + content hash | Owner-only role | The founder is the Owner (single user v1); hash check unchanged |
| Suppression (GC-D*) | Global across workspaces | This founder's list (opt-outs from any channel); hashed record survives deletes and restores |
| Account stopped / new reply (GC-C1) | Capture within 5 min | Fresh Gmail check immediately before each send |
| Reply capture health (GC-J1) | Provider sync | Last successful check < 5 min, else blocked |
| Legal identity + footer (GC-F*) | Same | Same; unsubscribe = mailto link + "reply STOP" (Gmail's one-click rule applies to senders of ~5,000/day; we cap at 30) |
| Region (GC-F3, D108) | Same | Same |
| Domain health (GC-E*) | Provider data + Postmaster | DNS checks via DoH; bounces + spam-like replies from the inbox |
| Caps + ramp (GC-B*) | Atomic counters | Same counters in one transaction; sending lock prevents a second device |
| Send window | Server scheduler | Local scheduler; window re-checked at send time |
| Outbox: send once (GC-B6) | sends row + reconcile | Same, plus Sent-folder Message-ID check before every send |

## 7. Trust and security
- **Where your data lives** page: "Your data is in this browser and your Google Drive. AI requests go to Anthropic with your key. Email goes through your Gmail. We (the makers) never receive any of it." Shows storage status, last backup, connected accounts, and buttons to export, delete everything, and disconnect Google.
- **Security headers (our rules):** Content-Security-Policy allowing connections only to the site itself, `api.anthropic.com`, Google APIs/sign-in, and `dns.google`; no third-party scripts, ads or analytics; all code self-hosted; Trusted Types; no `eval`.
- **AI key protection:** stored only on this device, never in backups or logs; masked on screen; "Remove key" button; app-level daily cap.
- **Prompt-injection guard (QX, GC-G2) kept:** research pages come back through Claude's web fetch into a tool-less extraction call; the model never has a "send" tool; every send is code behind canSend and the founder's approval. Claude's web fetch can only open URLs the user gave or that came from search results.
- **Supply chain:** deploys only from protected `main` through CI; 2-factor on GitHub and Cloudflare; dependency checks (existing BR rails); the app shows its version and "what changed".
- **Privacy/compliance:** the founder is the data controller for their prospects; deletion and export are local and complete; a prospect's opt-out record (hashed) survives deletion. EU data residency is naturally met (data on the founder's device and their Drive).

## 8. Updates without losing data
- New versions download in the background; banner "Update ready — back up & reload". Never auto-reload mid-edit.
- Before migrating: automatic backup snapshot. Migrations are forward-only, run once by the leader tab, inside a transaction; on failure: roll back, keep the old version running, show "Update paused, your data is safe", report.
- All tabs must run the same version: an old tab detecting a newer schema goes read-only and asks to reload.
- Every released schema version is kept as a test fixture; CI upgrades each old fixture to the newest version and compares data.

## 9. What happens to the existing plan
- **Unchanged in substance:** FEATURES (most), STAGE_PLAYBOOKS, SCREENS_SPEC, UI_COPY, tokens/design, AGENTS prompts and stage configs, EVALS, LEARNING (per founder), LINKEDIN_HELPER default copy-and-open, GUARDRAILS rules (re-homed in the browser), rails BR-1…BR-12 (with browser rungs).
- **Rewritten:** DATA_MODEL §6 RLS → app-level checks; jobs (Trigger.dev → local job table); safe fetch (our server → Claude web fetch + QX); mail adapter (Unipile → Gmail from the browser); auth (Supabase Auth → Google sign-in); ops (BP-09b/13b → static hosting, backups, diagnostics).
- **Changed features:** booking webhooks → email parsing; notifications → in-app plus optional email to self; Outlook → later via Microsoft sign-in in the browser; teams, Viewer, agency workspaces, sign-off links, client reports (F-S8 group) → v2 via shared Drive files or an optional self-hosted sync, not in v1; SSO and residency → largely moot (Google sign-in; data on device); agency billing → off until a spend is approved.
- **Build plan:** BP-00a…BP-31 re-cut around a backbone (static site, browser database, backup/restore, Google sign-in, AI client, Gmail, local jobs, health page) and a thin end-to-end slice, then features. Tests-first and the independent review repeat.

## 10. New risks to add to the bug register (≈35 rows; examples)
Storage purge (Safari 7-day), quota exceeded, persist() denied, private browsing (no persistence: warn and block real work), IndexedDB corruption, leader-tab handover mid-write, two devices sending, backup upload interrupted, backup restored over newer local data, checksum mismatch, schema mismatch between tabs, failed migration, service-worker serving stale code, token expiry mid-send, popup blocked for Google sign-in, Workspace admin block, Drive quota full, DoH lookup failure, Anthropic CORS/rate-limit/429 storms, key revoked, cost estimate wrong, clock/time-zone changed on the laptop, laptop sleep during a send, Message-ID search lag in Sent, mailto unsubscribe missed, browser extension interfering with the page, CSP blocking a needed call, address change orphaning data.

## 11. Test plan additions
- Playwright on Chromium, WebKit (Safari engine) and Firefox for every e2e test.
- Persistence suite: reload, close/reopen, simulated storage wipe → auto-restore, simulated quota error, private window.
- Backup suite: round trip byte-equal, corrupted backup rejected, restore picks newest verified, older-version backup upgrades cleanly.
- Concurrency suite: two tabs, two simulated devices with the lock, crash after Gmail accepts (exactly one email).
- Token suite: expired Google token mid-session, popup blocked, consent missing a scope.
- Fake Gmail, fake Drive and fake Anthropic for all automated tests; live smoke tests only on Alicia's accounts with her credits and the mail sink rule (sends only to her own addresses outside production).

## 12. Decisions taken by Claude (our rules) and the few for Alicia
- Ours: IndexedDB not OPFS; strict durability; backup cadence and retention; AI key not backed up; one sending device; send sessions; mailto unsubscribe; passphrase encryption optional/off; block sending after 24 h without a verified backup.
- Alicia's: (1) approve D118 + this check (done, M79); (2) address: free `*.pages.dev` now, custom domain decided before launch (D119, M78).

## Sources (read 2026-12-01)
WebKit storage policy and 7-day cap (webkit.org); MDN storage quotas and eviction; Google Identity Services token model; Google brand verification (authorized domains); Google restricted-scope verification and API Services policy; Google Workspace admin third-party app access; Gmail email sender guidelines FAQ; Google Public DNS JSON API; PGlite docs (multi-tab worker, IndexedDB); Anthropic CORS header and web fetch/search tools; Cloudflare Pages limits.
