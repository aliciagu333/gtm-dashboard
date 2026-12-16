# Run your own copy (self-host)
> Purpose: how anyone runs their own free copy of the GTM dashboard · Load: cold · BP-29 (F-S9-01, D622)

Your copy is a static website. Each founder's browser holds their database, their own AI key and
their Google sign-in, so there is no server to run and nothing to pay for. Every safety rule
(Owner approval before any send, the do-not-email list, the daily sending cap, the opt-out footer,
stop-on-reply, the kill switch) is always on: no setting, environment variable or config key turns
one off, and the build fails if code tries (`tooling/checks/guardrail-flags.mjs`).

You need: a GitHub account, a free Cloudflare account (no card) and a Google account. A custom
domain is optional; the free `<project>.pages.dev` address works.

## 1. Try it on your computer

These blocks are what CI runs on a fresh clone in an empty folder (the `selfhost` job), so they
always work as written. They need Node 24 and pnpm 9.15.9 (`corepack enable`).

```selfhost
pnpm install --frozen-lockfile
```

```selfhost
pnpm build
```

```selfhost
node tooling/serve-out.mjs 4319 > /tmp/selfhost-serve.log 2>&1 &
sleep 3
node tooling/ops/smoke.mjs --url http://localhost:4319 --env staging --tries 3
```

The smoke check confirms the page, `status.json` and the security headers are served. Open
http://localhost:4319 and choose "Try with sample data" to look around without signing in.

## 2. Put it online for free

1. Fork this repository on GitHub.
2. Follow the one-time setup in [docs/ops/RUNBOOK.md](ops/RUNBOOK.md) ("One-time setup") with your
   own free Cloudflare account. Your site is served at `https://<your-project>.pages.dev`. Every
   merge to `main` then deploys through the same checks as the original (see "Deploy" there).

## 3. Your own Google sign-in client

1. In Google Cloud console, create a project and an OAuth client of type "Web application".
2. Under **Authorized JavaScript origins**, add your `https://<your-project>.pages.dev` address
   (and `http://localhost:4319` for local tries).
3. Keep the consent screen in **Testing** while only you and up to 100 test users sign in; add
   each user's address as a test user. Testing sign-ins end after 7 days, so you sign in again
   weekly. To go past 100 users or stop the weekly sign-in, submit the app for Google
   verification (free; see docs/GOOGLE_VERIFICATION.md).
4. Put the client id in the GitHub variables named in the runbook. Client ids are public; never
   put a client secret anywhere (the app does not use one).

## 4. Your own AI key

Each founder pastes their own Anthropic key in Settings → AI. It stays in their browser, is never
backed up and never reaches you. Usage is billed to them by Anthropic, with the in-app spending cap.

## What you are responsible for

Running a copy makes you responsible for how it is used: see "Compliance responsibilities" in the
README.
