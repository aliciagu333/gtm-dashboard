# Tool choices (D112): evidence-based defaults

**Superseded by D118 (M79):** the $0 browser-first design in FOUNDATION_ZERO_COST.md replaces this list. Kept for history and as fallbacks if a spend is ever approved (R37).

Date: 2026-12-01. Made by Claude from web evidence under D112. Owner review isn't needed. Each choice sits behind an adapter or config, so it can be reversed (D112, D109). All rows are recorded as D113.

**Beta-scale assumption (used for every cost):** 10 founders, 30 sends/day each, 300 researched accounts/month each. Derived volumes are our estimates:
- 10 connected mailboxes (plus 1–2 on staging)
- about 6,000 address verifications a month (3,000 accounts × ~2 contacts)
- under 3,000 sign-in and product emails a month

Prices are list prices read on 2026-12-01, excluding tax. "Price not public" means the vendor did not publish it.

## Decisions

| # | Need | Choice | Fallback | Why (3 key facts, with source) | Cost at beta scale | Risks | Revisit when |
|---|---|---|---|---|---|---|---|
| 1 | Hosted mail provider with a pre-verified shared Google app (D109) | **Unipile** (its default Google OAuth app; Gmail + Outlook; EU-hosted) | **Nylas** Pro annual + Accelerator package (shared GCP app). **Rejected: Truto**, whose managed Google app excludes cold outreach. | (a) Unipile's own Google app is included in the per-account price with no extra fee. Gmail can connect in production without our own Google verification. Its scopes are gmail.send + gmail.readonly, plus labels [S5]. (b) Billing is per connected account: €49/mo minimum for up to 10 accounts, then €5 each for accounts 11–50. API calls are unlimited. There is a 7-day free trial [S2]. (c) Data is hosted only in France. Unipile is SOC 2 Type II (it says) and acts as processor, with a DPA on request. Gmail webhooks are listed [S6, S4]. Against the others: Truto's managed app excludes "cold outreach" and lead enrichment [S8]. Nylas includes its shared app only with Pro annual + the $2,400/yr Accelerator, or Enterprise, and its consent screen shows "Nylas" [S1, S9]. | Unipile: **€49/mo** (≈$55) covers the 10 beta mailboxes. Staging mailboxes beyond 10 cost €5 each. Nylas fallback: Pro annual (price "from $49/mo" monthly; the annual price isn't stated) + $2,400/yr Accelerator ≈ **$250+/mo** | **Shared app is a single point of failure.** One Google action against the app disconnects every inbox (SEC-48; the warning in [S10] comes from a competing vendor). Unipile's docs don't say whether it stores message bodies, or for how long [S6, S7]. Its terms make us responsible for complying with providers' terms and with e-communication laws, and they disclaim liability for provider changes [S7]. There is no free dev tier beyond the 7-day trial, so tests use the fake adapter + mail sink and staging uses a paid seat. Outlook webhooks aren't confirmed [S4]. | Our own Google verification + CASA passes (F-S9-06); Unipile states body retention ≥ 1 day; Google restricts the shared app; mailboxes > 50 |
| 2 | Email-address verification API (BP-06) | **ZeroBounce**, using the EU endpoint (api-eu.zerobounce.net) | **Bouncer** (EU-hosted) | (a) Independent-ish evidence: in a vendor-run test of 8,000 catch-all and greylisted addresses (Aug 2026), ZeroBounce gave a verdict on 97.7% and was right on 60.6% of contested addresses. MillionVerifier decided only ~40% and NeverBounce ~4%. The author's own tool ranked first, and the author discloses that bias [S12]. (b) EU-endpoint data is processed and stored in Frankfurt. A DPA is given at EU sign-up, and ZeroBounce is registered with the EU-US DPF [S15]. (c) Its rate limit of 80,000 validate requests per 10 s is far above our need. "Unknown" results aren't charged [S13, S14]. | ZeroBounce ONE **$99/mo** for 10,000 credits, unused credits roll over [S13]. Pay as you go starts at $39 per 2,000 (≈$117 for 6k). Bouncer fallback: $60 per 10,000 (≈$36–60/mo) [S16]. | Catch-all addresses: our rule already treats catch-all, risky and unknown as **unverified**, so they're blocked (BP-06). Coverage will drop on catch-all domains. In [S12], ZeroBounce had 61 false "valid" results, 57 of them on Mimecast-hosted domains, which risks bounces. Mitigation: hard bounces feed back to invalid. No vendor-neutral accuracy study exists; the vendor blog figures are claims [S11]. ZeroBounce's retention period isn't stated on its GDPR page [S15]. Bouncer erases data after 60 days [S17]. | Bounce rate > 2% on "valid" addresses; ZeroBounce publishes retention; a neutral benchmark appears |
| 3 | Transactional sender for sign-in codes and product emails (Supabase custom SMTP, D107) | **Postmark** | **Resend**, with an EU (Ireland) sending region | (a) Basic is $15/mo for 10,000 emails. Messages are kept 45 days by default. Postmark claims industry-leading deliverability and vetted IPs (a vendor claim) [S18]. (b) A signable DPA incorporates the EU SCCs, but data is stored in the US only [S20]. (c) Supabase allows custom SMTP on all plans [S23]. Resend fallback: free plan 3,000/mo (100/day), Pro $20/mo for 50k [S19]. Its sending regions include eu-west-1, but account data and logs stay in the US [S21]. | **$15/mo** (Postmark Basic). The Postmark free developer plan has 100/mo, so use the mail sink outside production. | Neither has full EU residency. Postmark is US-only, and Resend keeps logs in the US even with EU sending, which is a gap for BP-31 EU workspaces. Deliverability claims come from the vendors. | An EU workspace is sold (BP-31), so evaluate an EU-resident sender; or sign-in bounces or delays > 1% |
| 4 | Error tracking with server-side scrubbing and PII masking | **Sentry**, with server-side scrubbing on, Advanced Data Scrubbing rules, and app-side masking before send | **GlitchTip** (self-hosted, Sentry-SDK compatible). Not researched this session; see Unverified. | (a) Server-side scrubbing is on by default and Sentry recommends keeping it. It removes card-like values and keys such as password, token, secret, auth and bearer, and supports "Additional Sensitive Fields" [S25]. (b) Limits: IP-derived geo stays even with IP storage off unless a rule removes `$user.geo.**`, and single events can't be deleted [S25]. So we must mask in the app first, with the same hashing helper as Langfuse (D105). (c) Team plan is $26/mo annual ($29 monthly) with 50k errors and up to 90-day lookback. Data residency is listed on all plans. The plan also includes 1 cron monitor and 1 uptime monitor [S24]. | **$26/mo** (Team, annual) | Scrubbing is substring-based, so it can over-remove or miss names and bodies. App-side masking must be tested (a BP-09b test: a planted email in an error never appears in Sentry). EU region availability isn't confirmed on the pricing page. | Error volume > 50k/mo; an EU workspace needs an EU-only tracker |
| 5 | External uptime and heartbeat monitor | **Better Stack Uptime** (HTTP monitors + heartbeats) | **Healthchecks.io** for job heartbeats + Sentry uptime monitors ($1 each) for HTTP | (a) Free tier: 10 "monitors & heartbeats", 1 status page, Slack and email alerts. Data is stored in EU regions by default [S26]. (b) 50 more monitors cost $21–25/mo. Phone alerts need a $29–34/mo responder seat [S26]. (c) Healthchecks.io: free for 20 jobs, Business $20/mo for 100. It is ping-based heartbeat only, with no HTTP checks described [S27]. | **$0–25/mo.** Beta needs ~4 HTTP checks (app, unsubscribe route, inbound endpoints) + one heartbeat per scheduled job. Above 10 in total, add the $21–25 pack. | Better Stack's free tier is labelled "for personal projects", so budget for paid. Its free-tier check interval isn't stated. | More than 10 monitors; on-call needs phone alerts |
| 6 | Hosting tiers for point-in-time restore, no auto-pause, preview protection and EU residency | **Supabase Pro** (2 projects: prod + staging) + PITR 7 days on prod; **Vercel Pro** (1 seat) with Standard Protection + Vercel Authentication on previews; **Trigger.dev Hobby** at beta, Pro at scale | Supabase Team ($599/mo) only if 14-day backups or org features are needed. Trigger.dev self-host (Apache 2.0) for EU workspaces | **Supabase:** Pro from $25/mo and never paused (Free pauses after 1 week inactive). Extra project from $10/mo, with $10 compute credit [S23]. PITR is $100/mo per 7 days, billed hourly at $0.137/h, on any compute size. Recovery point is ~2 min, and daily backups stop when PITR is on [S28]. **Vercel:** Pro is $20/seat/mo with $20 usage credit [S32]. Standard Protection and Vercel Authentication are available on all plans with no paid add-on. Password Protection costs $20/mo per project [S30, S31]. **Trigger.dev:** Hobby $10/mo (50 concurrent runs, 100 schedules, 7-day logs, 5 preview branches). Pro $50/mo (200+ concurrent, 30-day logs) [S33]. Its EU worker region runs compute only; operational and log data stays in us-east-1 [S34]. | Supabase ≈ $25 + $10 (staging) + $100 (prod PITR) = **≈$135/mo**, plus compute above Micro. Turn PITR on staging only for the quarterly drill, about $3.30 a day. Vercel **$20/mo**. Trigger.dev **$10/mo** (Hobby). **Total ≈ $165/mo** | **EU residency can't be fully met on the cloud stack.** Trigger.dev logs stay in the US [S34], and Vercel doesn't publish a residency statement [S32]. An EU workspace (BP-31) needs Supabase in an EU region (not confirmed this session), self-hosted Trigger.dev, and EU-only traces. Vercel Hobby's commercial-use limit wasn't confirmed, so Pro is chosen anyway for team features, drains and spend management [S31]. | First EU workspace; log retention > 7 days needed; concurrency > 50 |
| 7 | Langfuse | **Langfuse Cloud EU now**, with app-side masking (D101/D105 hashing helper), **self-host by P8** on a production-grade deployment (not Docker Compose) | Langfuse self-hosted now on Kubernetes/Helm or a cloud-provider template | (a) Cloud has an EU region and a GDPR DPA on all plans. Client-side masking is listed on every plan [S36]. (b) Plans: Hobby free (50k units/mo, 30-day access, 2 users); Core $29/mo (100k units, 90 days, unlimited users, +$8 per 100k) [S36]. (c) Self-hosting needs Web and Worker containers + PostgreSQL + ClickHouse + Redis/Valkey + S3-type storage. Docker Compose is described as a single VM "without high availability, scaling, or backups". Production options are Helm/Kubernetes, AWS, Azure or GCP. Some features need an enterprise licence key [S35]. | **$29/mo** (Core). Units at beta are estimated at 100–200k/mo, so overage could be $0–8. | D105 says "Langfuse self-hosted in Docker". Langfuse itself calls Compose test-only, so record a D# that local dev uses Compose and production self-host uses Helm or a cloud template. Masking must happen before export. Running ClickHouse ourselves is real operations work. | P8, or an EU workspace with a "no third-party traces" demand, or units > 300k/mo |
| 8 | Enrichment vendors cleared under GC-G1 (no LinkedIn-derived data) | **None cleared; founder CRM imports only** | Re-check **Hunter** first if it states in writing that it uses no LinkedIn data. It is the closest candidate. | (a) Hunter says its data comes from "the public web" and shows the source of each email, but it doesn't say whether LinkedIn is excluded [S38]. (b) People Data Labs lists licensed proprietary suppliers plus public sources and doesn't address LinkedIn either way [S39]. (c) Apollo's help centre says it blends a contributor network, email signals, crawlers and partners, without excluding LinkedIn [S40]. Apollo and Seamless.ai were removed from LinkedIn around March 2025, with press linking it to their LinkedIn-scraping Chrome extensions [S41]. Clearbit/HubSpot and Crunchbase weren't confirmed this session (see Unverified). | $0 | Founders get no paid enrichment at beta, so research relies on the quarantined public-web fetcher + CRM import. A vendor's silence isn't proof of no LinkedIn data, so we don't clear any. | A vendor publishes an explicit no-LinkedIn sourcing statement or contract clause |
| 9 | SSO (SAML/OIDC) on Supabase (BP-31) | **Supabase Auth SAML 2.0** (Pro plan, configured with the CLI per workspace domain) | A dedicated SSO broker if OIDC or Single Logout is required. Not researched; see Unverified. | (a) SAML 2.0 is on Pro and above and off by default. It is configured with `supabase sso add` (CLI ≥ 1.46.4) using metadata and domains, and multiple tenants are supported [S29]. (b) Pro includes 50 SSO MAU, then $0.015 per MAU [S23, S29]. (c) Limits: SAML only on this page (no OIDC enterprise SSO); no Single Logout; no IdP-initiated flow with PKCE; SSO users aren't linked to same-email accounts; Entra needs a unique EntityID that can't be changed later [S29]. | **$0** at beta (≤ 50 SSO MAU included) | Duplicate accounts for the same email, so reference users by UUID. The pricing page lists Team SSO as "Contact Us", which conflicts with the Auth row [S23]. | A customer needs OIDC or SLO, or SSO MAU > 50 |
| 10 | Payment processor for agency billing, with test mode | **Stripe** (Billing + Invoicing; test mode/sandbox during build) | **Paddle** (merchant of record). Not researched; see Unverified. | (a) No setup or monthly fees on standard pricing. US cards cost 2.9% + 30¢ [S42]. (b) Stripe Billing pay-as-you-go is 0.7% of billing volume [S42]. (c) Invoicing Starter is 0.4% per paid invoice [S42]. Test mode wasn't on the pricing page (see Unverified). | **$0** until an agency pays. Then ≈ 2.9% + 30¢ + 0.7% (Billing) or 0.4% (Invoicing) per payment. | The fee stack adds up on small invoices. Sales tax/VAT handling isn't covered here. | Agencies outside the US/EU or tax-handling needs |

**Indicative monthly total at beta scale (our estimate):** ≈ **$390–430/mo**, made up of:
- Unipile ~$55–65
- ZeroBounce $99
- Postmark $15
- Sentry $26
- Better Stack $0–25
- Supabase ~$135
- Vercel $20
- Trigger.dev $10
- Langfuse $29

Payment fees come on top, scaling with billed volume.

## Sources (all read 2026-12-01)

| # | Title | URL |
|---|---|---|
| S1 | Nylas pricing | https://nylas.com/pricing/ |
| S2 | Unipile API pricing ("One simple offer") | https://www.unipile.com/pricing-api/ |
| S3 | Truto pricing | https://truto.one/pricing |
| S4 | Unipile: Best Nylas Alternative (vendor marketing) | https://www.unipile.com/alternative-nylas/ |
| S5 | Unipile developer docs: Google OAuth | https://developer.unipile.com/docs/google-oauth |
| S6 | Unipile security & compliance | https://www.unipile.com/security-compliance/ |
| S7 | Unipile general conditions of use | https://www.unipile.com/terms-of-use/ |
| S8 | Truto: Google (managed verified app) | https://truto.one/google/ |
| S9 | Nylas docs: Google shared GCP app | https://developer.nylas.com/docs/provider-guides/google/shared-gcp-app/ |
| S10 | DEV: The hidden risk of using shared OAuth apps (author sells a competing service) | https://dev.to/aspantel/the-hidden-risk-of-using-shared-oauth-apps-nylas-unipile-etc-3p5f |
| S11 | Instantly: 2026 Email Verification Benchmark (vendor content, claims not measured) | https://instantly.ai/blog/2026-email-verification-benchmark-accuracy-scores-for-8-top-tools/ |
| S12 | Anymail Finder: Email Verifier Benchmark, 8,000 hard addresses (Sep 2026, vendor-run, dataset published) | https://anymailfinder.com/blog/email-verifier-benchmark |
| S13 | ZeroBounce validation pricing | https://www.zerobounce.net/email-validation-pricing |
| S14 | ZeroBounce docs: API rate limits | https://www.zerobounce.net/docs/api-dashboard/api-rate-limits |
| S15 | ZeroBounce GDPR | https://www.zerobounce.net/gdpr |
| S16 | Bouncer pricing | https://www.usebouncer.com/pricing/ |
| S17 | Bouncer GDPR | https://www.usebouncer.com/gdpr/ |
| S18 | Postmark pricing | https://postmarkapp.com/pricing |
| S19 | Resend pricing | https://resend.com/pricing |
| S20 | Postmark GDPR FAQ | https://postmarkapp.com/support/article/1218-gdpr-faq |
| S21 | Resend docs: Choosing a region | https://resend.com/docs/dashboard/domains/regions |
| S22 | Nylas docs: Data residency (US Iowa / EU London) | https://developer.nylas.com/docs/dev-guide/platform/data-residency/ |
| S23 | Supabase pricing | https://supabase.com/pricing |
| S24 | Sentry pricing | https://sentry.io/pricing/ |
| S25 | Sentry docs: Server-side data scrubbing | https://docs.sentry.io/security-legal-pii/scrubbing/server-side-scrubbing/ |
| S26 | Better Stack pricing | https://betterstack.com/pricing |
| S27 | Healthchecks.io pricing | https://healthchecks.io/pricing/ |
| S28 | Supabase docs: Database backups | https://supabase.com/docs/guides/platform/backups |
| S29 | Supabase docs: SAML 2.0 enterprise SSO | https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml |
| S30 | Vercel docs: Deployment Protection (updated 2026-09-15) | https://vercel.com/docs/deployment-protection |
| S31 | Vercel docs: Hobby plan (updated 2026-11-12) | https://vercel.com/docs/plans/hobby |
| S32 | Vercel pricing | https://vercel.com/pricing |
| S33 | Trigger.dev pricing | https://trigger.dev/pricing |
| S34 | Trigger.dev: Multi-region workers, static IPs and AWS | https://trigger.dev/launchweek/2/regions-static-ips-aws |
| S35 | Langfuse self-hosting | https://langfuse.com/self-hosting |
| S36 | Langfuse pricing | https://langfuse.com/pricing |
| S37 | Vercel docs: Fair use guidelines (updated 2026-11-12) | https://vercel.com/docs/limits/fair-use-guidelines |
| S38 | Hunter: Our data | https://www.hunter.io/our-data |
| S39 | People Data Labs docs: Data sources & compliance | https://docs.peopledatalabs.com/docs/data-sources |
| S40 | Apollo knowledge base: Apollo Data Overview | https://knowledge.apollo.io/hc/en-us/articles/19331318468621 |
| S41 | MarTech: Lead gen providers disappearing from LinkedIn | https://martech.org/a-pair-of-lead-gen-providers-have-disappeared-from-linkedin/ |
| S42 | Stripe pricing | https://stripe.com/pricing |

## Unverified points

1. **Unipile:**
   - Whether it stores message bodies, and for how long.
   - Whether its Google consent screen shows "Unipile".
   - Whether Outlook has webhooks.
   - Whether its acceptable-use stance allows founder-approved outbound prospecting.

   Ask Unipile in writing before BP-11, and log the answer as a D#. If it says no, switch to Nylas.
2. **Nylas:** the Pro annual price; whether v3 stores message bodies; which Gmail scopes the shared app allows; any cold-outreach restriction.
3. **Truto:** only its Google page was read. The cold-outreach exclusion may change.
4. **ZeroBounce:** the retention period for API-validated addresses, and SOC 2/ISO status.
5. **Bouncer:** catch-all handling and API rate limits. No accuracy evidence was found.
6. **Sentry:** whether an EU (Frankfurt) region is among the residency options. Pricing says only "Data Residency" on all plans.
7. **GlitchTip (fallback 4), a dedicated SSO broker such as WorkOS (fallback 9), and Paddle (fallback 10)** weren't researched this session.
8. **Supabase:** EU region availability (Frankfurt etc.) wasn't re-read this session. Team-plan SSO conflicts on the pricing page.
9. **Vercel:** the EU function region (e.g. fra1) and the Hobby commercial-use restriction weren't confirmed; the fair-use examples didn't render.
10. **Trigger.dev:** which plans include the EU worker region, and where run payloads are stored.
11. **Better Stack:** free-tier check interval, and whether "personal projects" excludes our use.
12. **Stripe:** test mode/sandboxes weren't confirmed on the pricing page. They're widely documented in Stripe's developer docs, but those weren't re-read here.
13. **Enrichment:** Clearbit/HubSpot Breeze Intelligence and Crunchbase sourcing pages weren't read. A Hunter written no-LinkedIn statement hasn't been requested.
14. **Beta volumes** (verifications ~6k/mo, Langfuse units 100–200k/mo, ~3k transactional emails/mo) are our estimates.
