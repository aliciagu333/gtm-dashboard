# AG-12 Technical backbone — Gmail/Outlook access, stack, data model, integrations, ops
> Serves: R9, R12, R23, R31, R32 · Run: 2026-11-30 · Saved by orchestrator from agent text return
Confidence key: High* = the rule-setting authority itself (single but definitive); High = ≥2 independent sources.

## Conclusions
1. Sending alone needs no security audit; reading replies or writing drafts does. gmail.send = sensitive (verification ≤10 days, no CASA); gmail.compose/readonly/modify/metadata = restricted (verification + annual CASA). "Drafts-only" is NOT the cheap path. [C1–C4]
2. Hackathon: founder's own Google Cloud project set to Internal (project must belong to the Workspace org; a Workspace admin may need to allow restricted Gmail scopes): no verification, no 100-user cap, no warning screen; gmail.modify (send + read replies) today. @gmail.com fallback: Testing mode (warning screen, re-consent every 7 days). [C5–C7]
3. Launch (path = L): open source → each founder brings own Google Cloud project (Internal for Workspace) via setup wizard. Hosted → start gmail.send + non-restricted reply capture; buy CASA Tier 2 once demand proven (~$540–$720, 1–3 weeks, yearly). [C3, C8–C10]
4. Don't build on SMTP/app passwords: Workspace blocks password-only third-party sign-in since 2025-05-01; Exchange SMTP AUTH Basic off by default end of Dec 2026. [C11, C12]
5. Outlook/M365: delegated Mail.Send + Mail.ReadWrite need no admin consent; unverified multi-tenant apps can be blocked; publisher verification free but needs Partner Program ID; self-host = single-tenant app in founder's tenant; no CASA equivalent found. [C13–C15]
6. Gmail Limited Use: no training AI beyond that user's personalised model; no sale/transfer; prompt-injection defences required → cross-founder learning only from founder-confirmed outcome labels or per workspace. [C16, C17; design L]
7. Volume: Workspace 2,000/rolling 24h (500 trial); practitioners 10–30 cold/mailbox/day ramped; suspension triggers = bursts, shifting IPs, odd-hour activity → default (D66): ramp from 10/day, cap 30 approved sends/day, random spacing; hackathon sends from the founder's real Workspace domain at low volume, separate sending domain at launch. [C18–C20; default L]
8. Legal floor: CAN-SPAM covers B2B (opt-out, postal address, accurate headers, opt-out ≤10 business days; product default 48h). Gmail: all senders SPF or DKIM; SPF + DKIM + DMARC + one-click are bulk-sender (~5,000+/day) rules — we require all three by default (L, stricter choice); spam <0.1%, never 0.3%+. [C21–C23]
9. Stack: Next.js + TypeScript on Vercel, Supabase (Postgres + Auth), Trigger.dev for long agent jobs (Vercel stops functions at 300s Hobby / 800s Pro; Trigger.dev no max duration, Apache 2.0, $5 free credit). Runner-up Inngest (50k free, 5 concurrent steps). Temporal too heavy (L). [C24–C27]
10. Supabase Pro ($25/mo) for the demo — Free pauses after 1 week, no backups. [C28]
11. Claude Code familiarity: no direct evidence; proxy = Stack Overflow 2025 usage (Postgres 55.6%, TS 43.6%, Next.js 20.8%). [C29, L]
12. Data model: every fact an evidence-claim row (URL, ≤14-word quote, date, tier, confidence); messages/replies/meetings/deals/lessons point back to claims; matching companies by domain, people by email → LinkedIn URL → pg_trgm (default 0.3) with human review for middle scores. [C30, L]
13. Integrations: founder's own booking link + webhook (Calendly API/webhooks free since 2026-11-06, API bookings 5/user/day; Cal.com v2 open); Google Calendar scopes sensitive (no CASA); Recall.ai $0.50/h + $0.15/h transcription — start with paste/upload (L); CRM CSV (L); LinkedIn manual queue. [C31–C35]
14. Ops: run log in Postgres + Langfuse (50k units/mo free, 30-day retention; Core $29); GitHub Actions free on public repos; secrets in env vars only, encrypt OAuth tokens (L); daily cost cap per workspace (L). [C36, C37]

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | gmail.send Sensitive; gmail.labels Non-sensitive | S1 (S5 agrees) | 2026-09-10 | T1 | official list | Stated | High |
| C2 | compose, readonly, modify, metadata, insert, mail.google.com Restricted | S1, S5 | 2026-09 / 2025-08 | T1, T2 | – | Stated | High |
| C3 | Restricted scopes need CASA, revalidated yearly; level depends on users/scopes/signals | S2, S5 | 2026 / 2025-08 | T1, T2 | – | Stated | High |
| C4 | Sensitive verification: privacy policy, domain, justification, demo video; ≤10 days; no security assessment | S28 | 2026-11-10 | T1 | – | Stated | High* |
| C5 | Internal apps skip verification, warning screen, 100-user cap | S6, S3 | 2026 | T1 | – | Stated | High* |
| C6 | Testing mode: 100 test users, warning screen, tokens expire 7 days | S3, S5 | 2026 / 2025-08 | T1, T2 | – | Stated | High |
| C7 | "Personal mode": creator-only, no warning, not convertible | S6 | 2026 | T1 | – | Stated | High* |
| C8 | CASA Tier 2 via TAC ~$540–$720 (Aug 2025) or $540–$1,800 (2024); others ~$700–$3,000+; Tier 3 ~$4.5k+ | S5, S4 | 2025-08 / 2024 | T2/T3 | ~10 vendor prices | Stated | Med |
| C9 | CASA ~5–20 days; TAC Tier 2 1–3 weeks | S5, S4 | 2025 / 2024 | T2/T3 | – | Stated | Med |
| C10 | After approval, unverified screen + 100-user cap removed | S5, S6 | 2025 / 2026 | T2, T1 | – | Stated | High |
| C11 | Workspace blocks password-only third-party sign-ins since 2025-05-01 | S24 | 2026 | T1 | – | Stated | High* |
| C12 | Exchange SMTP AUTH Basic off by default from Dec 2026; final removal TBA H2 2027 | S25 | 2026-01 | T3 reporting T1 | – | Stated | Med |
| C13 | Graph delegated Mail.Read/ReadWrite/Send: no admin consent; application perms need admin | S21 | 2026 | T1 | – | Stated | High* |
| C14 | Users can't consent to unverified multi-tenant apps registered after 2020-11-08 (risk-based step-up on); verification free with Partner ID | S9 | 2024–26 | T1 | – | Stated | High* |
| C15 | Admins can limit consent to verified publishers + low-impact permissions | S8 | 2025–26 | T1 | – | Stated | High* |
| C16 | Limited Use: no AI/ML training beyond user's own model; no sale/transfer; summaries + CRM use allowed | S7 | 2026-09-03 | T1 | – | Stated | High* |
| C17 | Policy requires prompt-injection protection | S7 | 2026-09-03 | T1 | – | Stated | High* |
| C18 | Workspace 2,000/day rolling; merge 1,500; trial 500 until $100 | S10 | live | T1 | – | Stated | High* |
| C19 | Cold: start 10–15/day, +5/week, cap 25–30 (<50 incl. warm-up), spread over work hours | S23 | 2026 | T2 | n/a | Stated | Med |
| C20 | Suspension triggers: bursts, shifting IPs, templated content, odd-hour refreshes, bounces, complaints | S22 (+S23) | 2026-10-19 | T2 (sells alternative) | anecdotal | Stated | Med |
| C21 | CAN-SPAM no B2B exemption; postal address, opt-out ≤10 business days; up to $53,088 | S30 | 2024-01 | T1 | – | Stated | High* |
| C22 | Bulk senders (~5,000+/day) to Gmail: SPF + DKIM + DMARC p=none; all senders: SPF or DKIM | S11 | 2026 | T1 | – | Stated | High* |
| C23 | Spam <0.1%, never 0.3%+ (Postmaster user-reported); enforcement since Nov 2025; one-click for promotional | S11 | 2026 | T1 | – | Stated | High* |
| C24 | Vercel max duration Hobby 300s; Pro/Ent 800s, 1,800s beta | S12 | 2026-08-24 | T1 | – | Stated | High* |
| C25 | Trigger.dev Free $5 credit, 20 concurrent; Hobby $10; Pro $50; no max duration; Apache 2.0; self-hostable | S13 | 2026-11 | T1 vendor | – | Stated | High* |
| C26 | Inngest Free 50k executions, 5 concurrent steps; Pro from $99 | S14 | 2026-11 | T1 vendor | – | Stated | High* |
| C27 | Temporal too heavy for a non-coder | – | – | – | – | Judgment | L |
| C28 | Supabase Free pauses after 1 week, no backups; Pro $25 daily backups | S15 | 2026-11 | T1 vendor | – | Stated | High* |
| C29 | SO Survey 2025: Postgres 55.6%, TS 43.6%, Next.js 20.8% | S16 | 2025 | T1 | self-selected devs | Stated; Claude link inferred | Med |
| C30 | pg_trgm similarity 0–1, default threshold 0.3, GIN/GiST indexes | S29 | current | T1 | – | Stated | High* |
| C31 | Calendly API + webhooks free since 2026-11-06; API bookings 5/user/day | S20 | 2026-11-06 | T1 vendor | – | Stated | Med |
| C32 | Cal.com v2: API key/OAuth, 120 req/min; Platform closed to new signups 2025-12-15 | S19 | 2026 | T1 | – | Stated | High* |
| C33 | Most Google Calendar scopes sensitive (to re-source from S17, Google's Calendar scopes page) | S5 | 2025-08 | T2 | – | Stated | Med |
| C34 | Recall.ai $0.50/recording hour, $0.15/h transcription | S18 | 2026-09-14 | T1 vendor | – | Stated | High* |
| C35 | LinkedIn manual (brief constraint) | Brief | – | – | – | Constraint | – |
| C36 | Langfuse Hobby 50k units/mo, 30-day retention; Core $29 | S26 | 2026-11 | T1 vendor | – | Stated | High* |
| C37 | GitHub Actions free on public repos | S31 | 2026 | T1 | – | Stated | High* |
| C38 | Gmail API 6,000 quota units/min/user/project; new quotas 2026-05-01 | S27 | 2026 | T1 | – | Stated | High* |

## Exploration
E1 drafts restricted, sends not → approve in app, send via gmail.send (cheaper to certify, better measurement). E2 reply capture without restricted scopes (L, untested): per-founder inbound address via Reply-To/CC, Gmail filter auto-forward (best), or manual "replied" button. E3 Limited Use → lessons as abstract founder-approved statements per workspace ("your data trains no one else's model" = selling point). E4 prompt-injection defence now a policy requirement. E5 send the booking link rather than booking via API. E6 Vercel Workflows (no time limit) is a one-vendor alternative to Trigger.dev; Trigger.dev kept for open source + self-hosting (C25).

## Surprises
gmail.compose restricted while gmail.send only sensitive; Google "personal mode"; Calendly API opened to Free 3 weeks ago; Vercel Pro 30-min functions (beta).

## What would change our strategy
Lane on @gmail.com not Workspace → Testing or personal mode; Google reviewers reject AI cold outreach → hosted path blocked; CASA assigns Tier 3 → ~$4.5k+; Trigger.dev free credit too small → Hobby $10.

## Unanswered / weak
Personal-mode token lifetime; per-method quota units; Microsoft Calendars.ReadWrite admin consent; Microsoft's own SMTP post (used secondary summary); Vercel prices unverified; recording-consent law not researched (see AG-11); no direct Claude Code familiarity evidence.
