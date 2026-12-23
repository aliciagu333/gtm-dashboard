# Foundation: a $0 website any founder can use
> Purpose: the backbone under R37 (spend zero dollars, zero cost risk) that still lets any founder use the product — what runs where, who pays for what, limits, and build order · Load: warm · Updated: 2026-12-01 · Decision: D118 (approved M79)

## 1. The idea in one line
A website that is only files (no server of ours). Each founder's own browser runs the app, keeps their data, and uses their own AI key and their own Gmail. Alicia hosts files for free and holds no card anywhere, so nothing can ever bill her, however many founders use it.

## 2. What runs where, and who pays
| Part | Where it runs | Built with | Who pays |
|---|---|---|---|
| The website | Cloudflare Pages free plan (static files only, no card; unlimited bandwidth) | Next.js static export / React | Nobody ($0) |
| "Light download" | Installable web app (PWA): an icon on the desktop or phone, opens without a browser bar, works offline for reviewing | Web app manifest + service worker | Nobody |
| The founder's data | Inside their browser: Postgres compiled to run in the browser (PGlite, Apache-2.0), saved in browser storage | Same tables as DATA_MODEL, minus multi-tenant server parts | Nobody |
| Backup + use on another device | An encrypted copy in the founder's own Google Drive, app folder only (drive.appdata / drive.file: non-sensitive scopes) | Google Drive API from the browser | Nobody (founder's free Drive) |
| AI research and drafting | Browser calls Anthropic directly with the founder's own API key (CORS opt-in header). Research uses Claude's own web search and web fetch, which run on Anthropic's side, so we need no server and hit no browser blocks | Anthropic Messages API | The founder (their key; Max, Ultra and Team plans include monthly API credits, claimed once; Pro does not, D264) |
| Sending + reading replies | Browser calls Gmail with the founder's Google sign-in (send + read). Email never touches any server of ours | Gmail API | Nobody (Gmail API is free) |
| Scheduled follow-ups | Run while the app is open (the daily review session or a background tab); due items wait, never skipped | Local job queue in the browser database | Nobody |
| Opt-outs | Reply "stop" + mailto unsubscribe header, caught from the founder's Gmail; per-founder do-not-contact list | Existing GC-D rules | Nobody |
| LinkedIn helper | Copy-and-open inside the website (no browser extension, which would need a paid Chrome Web Store registration) | LINKEDIN_HELPER default | Nobody |
| Research sources | Free public data (company sites, Companies House, GitHub, job pages) fetched by Claude's web fetch | – | Founder's AI tokens only |

Alicia's own outside accounts: GitHub (code) and Cloudflare (hosting), both free, no card. Plus a Google Cloud project for the "Sign in with Google" client, with no billing account.

## 3. Why not the alternatives
- **Vercel Hobby:** personal, non-commercial use only; this is a product for founders. Not allowed, whichever account.
- **GitHub Pages:** not allowed for commercial SaaS.
- **Our own server + database:** someone pays for it and must keep it running; it also holds everyone's email, which triggers Google's paid security assessment.
- **Our own AI key for everyone:** Alicia would pay for every founder's AI. With bring-your-own-key, each founder pays their own.

## 4. Google verification (the one gate to "any founder")
- Reading Gmail is a restricted scope; sending is sensitive. Until Google verifies the app: an "unverified app" warning and at most 100 founders.
- Google requires a paid third-party security assessment only for apps that store or move restricted data through a server; it advises designing so Google data stays on the user's device. This design does that. Open risk: Google may count sending reply text to Anthropic for triage as a transfer; mitigations: triage runs only on the founder's click/consent, and the verification form explains it. Google decides; first 100 founders are unaffected.
- Fallback for founders who don't connect Gmail: the existing "copy and send yourself" path.

## 5. Honest limits
- **Follow-ups go out only while the app is open.** The app is a daily tool, so a missed window means the email waits for the next session in working hours.
- **Teams and agencies (BP-32/33) are harder without a server.** v1 is one founder per browser; sharing comes later through a shared Drive file, or an optional self-hosted sync for those who want it.
- **No shared opt-out list across different founders** (each founder's data is theirs). Each founder's own list is enforced everywhere in their app.
- **If a founder clears their browser data without a Drive backup, their data is gone.** Backup is on by default after Google sign-in.
- **The founder's AI key lives in their browser.** Protected by a strict content-security policy, no third-party scripts, and a per-founder daily spend cap the app enforces.
- **Later features needing paid infrastructure** (company SSO, EU hosting, live agency billing) stay off until a specific spend is approved (R37).

## 6. Build order: research → map → backbone → see
1. **Backbone:** static site deployed free; installable app shell; browser database with migrations; Google sign-in; Drive backup/restore; AI client with the founder's key and a hard daily cap; Gmail send + read; local job queue; System health page. Gate: a fresh founder goes from the URL to a working, backed-up workspace with no server of ours, and Alicia's accounts show $0 with no card.
2. **Thin slice:** research one real company → draft → approve → send to own address → reply caught → account stops.
3. **Then the remaining features** in BUILD_PLAN order on this backbone; team/agency features re-planned for the no-server model.

## 7. Docs this changes once approved
DATA_MODEL (single-founder local database; RLS → app-level permission checks), AGENTS (web search/fetch replace our safe fetch server), GUARDRAILS_CODE (canSend runs in the browser; global suppression → per-founder), TOOL_CHOICES and OPS_COST (superseded), CLAUDE.md, BUG_PREVENTION rails, BUILD_PLAN and most build prompts.
