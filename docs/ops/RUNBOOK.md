# Ops runbook (BP-09b)

Plain steps for running the two websites. Everything here is free: Cloudflare Pages' free plan,
static files only, no Functions, Workers or paid add-ons, no card anywhere (R37, D118).

| Site | Address | Cloudflare Pages project | Google sign-in client |
|---|---|---|---|
| Staging (test) | https://gtm-dashboard-staging.pages.dev | `gtm-dashboard-staging` | staging client (repository variable `STAGING_GOOGLE_OAUTH_CLIENT_ID`) |
| Production | https://gtm-dashboard-df4.pages.dev | `gtm-dashboard` | production client (`PRODUCTION_IDENTITY` in `src/lib/env.ts` and repository variable `PRODUCTION_GOOGLE_OAUTH_CLIENT_ID`) |

Staging can only email Alicia's test addresses (`tooling/test-recipients.json`). Staging pages
carry `X-Robots-Tag: noindex`, so search engines don't list them.

## One-time setup (needs-alicia #19)

1. Cloudflare: a free account (no card) and an API token with only **Account → Cloudflare Pages → Edit**.
2. GitHub → Settings → Secrets and variables → Actions → **Secrets**: `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`. Never paste either anywhere else.
3. GitHub → Settings → Environments: `staging` and `production` (no required reviewer, D421).
4. GitHub → **Variables** (not secrets; client ids are public): `STAGING_GOOGLE_OAUTH_CLIENT_ID` and
   `PRODUCTION_GOOGLE_OAUTH_CLIENT_ID`. The production one must also be the value of
   `PRODUCTION_IDENTITY.googleOAuthClientId` in `src/lib/env.ts` (a one-line PR); if the two differ,
   the deploy stops with "does not use the production Google OAuth client id".
5. Google Cloud console: the production client lists `https://gtm-dashboard-df4.pages.dev` as its
   JavaScript origin, the staging client lists the staging address, and the consent screen is
   **In production** (not Testing; Testing sign-ins end after 7 days).

You do not create the Pages projects: the first deploy creates each one if missing
(`wrangler pages project create <name> --production-branch main`). Until the two secrets exist,
every deploy job says "skipped" and nothing is uploaded.

## Deploy

Nothing to do by hand. Merge a PR to `main`. When CI on that `main` commit is fully green
(`verify` and all three `e2e` engines), the `deploy` job runs `.github/workflows/deploy.yml`:

1. **Staging**: build with the staging address and client → check the headers → upload → smoke
   check the live site (page, `status.json`, security headers, new version).
2. **Production** (only after staging passed): Google limits check → build with the production
   address and client → check the headers → upload → smoke check.

A failing or cancelled CI run, a pull request, a branch push or a manual run deploys nothing. An
older `main` run never deploys over a newer one. If the upload fails, the previous build keeps
serving. The run's summary page (Actions → the CI run → Summary) shows what was deployed, the
Google status line ("N of 100 founders") and, on the first production deploy or when
`status.json` changed, a plain note to read.

## Roll back (one click)

1. GitHub → **Actions** → **Rollback** → **Run workflow**.
2. Pick the site (`production` or `staging`). Leave "deployment" empty to go back to the previous
   good build (or paste a deployment id from the Cloudflare dashboard).
3. Run. The summary says which build now serves.

It only switches which earlier build Cloudflare serves; nothing is built or uploaded. Founders'
data lives in their own browsers and is untouched (opt-outs included). Apps that are open show
"A new version is ready. Reload" instead of breaking; an older build that meets a newer
database goes read-only rather than writing to it.

Fallback without GitHub: Cloudflare dashboard → Workers & Pages → the project → Deployments → the
earlier good deployment → **Rollback to this deployment**.

The next green merge to `main` deploys forward again, so fix the problem in a PR before merging
anything else.

## Turn sending off or on (operator flag)

`public/status.json` is the switch every send session reads (at start and at least every 60 s):

```json
{ "sending": "off", "message": "Sending is paused for maintenance. Drafts are safe.", "google_consent_status": "in_production", "google_users": 12, "google_verification": "unverified" }
```

1. Edit `public/status.json`: set `"sending"` to `"off"` (or back to `"on"`) and write a plain
   `"message"` founders will see.
2. Open a PR, let CI pass, merge. The deploy prints a note that `status.json` changed.
3. Within 60 s of the new file going live, running sessions stop; new ones refuse to start.

If the file is missing, broken or can't be fetched, sending stops (fail closed). That is on
purpose: fix the file rather than working around it. A rollback is not a way to stop sending
(an older build may carry an older flag); merge the flag change instead.

## Google numbers in status.json

Nothing counts founders (no server, no analytics), so copy them from the Google Cloud console
(APIs & Services → OAuth consent screen) about once a week, or before a launch:

- `google_consent_status`: `in_production` (anything else stops the production deploy: Testing
  sign-ins end after 7 days).
- `google_users`: the user count shown there. At 90 or more while unverified, the deploy warns;
  an unverified app stops at 100 founders.
- `google_verification`: `unverified` until Google verifies the app, then `verified`.

## Rotate the Google OAuth client

Do this if a client id leaked into the wrong place, a client was deleted, or Google asks.

1. Google Cloud console → Credentials → **Create OAuth client ID** (Web application) with the
   same JavaScript origin as the old one (production or staging address).
2. Production: change `PRODUCTION_IDENTITY.googleOAuthClientId` in `src/lib/env.ts` and the
   `PRODUCTION_GOOGLE_OAUTH_CLIENT_ID` variable in GitHub, in the same PR. Staging: change the
   `STAGING_GOOGLE_OAUTH_CLIENT_ID` variable, then re-run the last `main` CI run.
3. Merge; the deploy refuses a build whose client does not match, so a mix-up can't ship.
4. After the new site is live and you have signed in with it, delete the old client in Google.
   Founders sign in once more; their data stays in their browsers.

## "Google suspended our client"

Signs: founders see a Google error page when signing in, or Google emails the project owner.

1. Turn sending off (above) with a message like "Google sign-in is paused; your data is safe on
   this device."
2. Read Google's email: it names the policy. Fix what it asks (usually the privacy page, the
   consent screen details or the requested permissions) and reply through the link in it.
3. If Google will not restore the client quickly, rotate to a new client (above) only after the
   cause is fixed; a new client for the same app can be suspended too.
4. When sign-in works again, turn sending back on.

Founders' data is never at risk here: it lives in their browsers and their own Google Drive.

## Live checks still pending (#19)

The pipeline is tested with `wrangler` stubbed and a fake Pages API. When #19 closes, re-run the
two live gates: (1) a merge to `main` deploys staging and production through CI, and a branch
push deploys nothing; (2) Alicia signs in on each site and each uses its own client id.
