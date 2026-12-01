# BP-03b: Agent platform 2: safe fetch, sources and evidence, quote checker
Serves: R2, R4, R12, R23, R31 | Decisions: D100, D105, D107, D108, D115 | Phase: P6 | Depends on: BP-03d (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M65, D110), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every web request goes through one safe fetch: addresses are checked when the connection is made, so no page can make the app reach internal or cloud-metadata addresses.
- A fact counts only if its source URL resolves and its quote is found in the page's visible main text.
- No agent has a send, calendar-write or LinkedIn tool, and no request ever goes to linkedin.com, lnkd.in or a LinkedIn-derived vendor.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/OPS_COST.md (free-source rate limits)
- docs/spec/AGENTS.md §0 rules 4–6, §1 EvidenceCard, §5 Rate limits
- docs/spec/DATA_MODEL.md §3b rows sources and evidence_claims
- docs/spec/GUARDRAILS_CODE.md GC-G1, GC-F4
Feature IDs covered: none directly (F-S2-11 lands in BP-03c on top of this). Guardrail IDs enforced: GC-G1, GC-F4.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-03b`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- WEB-01, WEB-02, WEB-03, WEB-04, WEB-17, SEC-18: resolve and check the address inside the connect step (private, loopback, link-local, metadata and IPv6-mapped ranges blocked); re-check every redirect; only http/https on ports 80/443.
- WEB-05, WEB-06, WEB-07, WEB-08: size, total-time and decompression limits; content type checked; charset detected.
- WEB-09, WEB-10, WEB-13, WEB-23, WEB-20: empty JavaScript shells, bot challenges, paywalls, soft-404s and search snippets are recorded as "couldn't read", never as evidence.
- WEB-11, WEB-12, WEB-14, WEB-15: robots.txt (5xx means disallow, 24 h cache), per-domain politeness, tenant-safe cache, homoglyph and punycode domains normalized before allow and deny checks.
- WEB-30, WEB-31, WEB-32, AI-40, AI-39: quote matching uses one defined normalization (NFC, quote marks, spaces, soft hyphens, no NFKC); a quote must be at least 6 words (our estimate) and in visible main content; re-verification handles pages that changed.
- AI-44: LinkedIn data cannot enter through search snippets, lnkd.in redirects or caches.
</bug_guards>

<objective>
Later agents can read the public web safely and can store only facts whose quotes are really on the page they cite.
</objective>

<scope>
In:
- Safe fetch with connect-time address checks, redirect re-checks, scheme and port limits, size, time, decompression and content-type limits, robots.txt, per-domain rate limits, LinkedIn and LinkedIn-derived hosts blocked; a network recorder used by every test suite.
- Source rate limits from AGENTS §5 (Companies House, EDGAR with the founder's User-Agent setting, Greenhouse, GitHub token) as settings.
- Migrations: sources and evidence_claims per DATA_MODEL §3b (linkedin URL constraint, source_id not null, quote ≤14 words), with RLS and the isolation test.
- Quote (excerpt) checker with the normalization above; "couldn't read" outcomes stored with their reason.
Out (do NOT do): QX and the fetchers that turn pages into facts (BP-03c); researcher and writers (BP-05+); any UI.
Be ambitious inside the scope: test redirects to blocked hosts, DNS that changes between lookup and connect, huge and slow pages, non-HTML files and pages in other languages.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags) and `bugs_for.py BP-03b` row as failing tests; commit and tag `bp-03b-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** create a free Companies House API key and a GitHub personal access token (read-only, public data), each with a click-by-click guide; she puts them in `.env.local` and the staging secret settings herself, never in chat. → Gate: a test fetch from each source succeeds within its rate limit.
3. Safe fetch and network recorder. → Gate: address, redirect, scheme and port tests pass.
4. Limits, content handling, robots.txt, politeness, source rate-limit settings. → Gate: limit tests pass.
5. sources and evidence_claims migrations. → Gate: constraints and isolation pass.
6. Quote checker and "couldn't read" outcomes. → Gate: GC-F4 tests pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
Not applicable: no UI in this prompt.
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a URL that resolves to 169.254.169.254, a private or IPv6-mapped address, or redirects there When fetched Then the connection is refused at connect time (WEB-01, WEB-02, WEB-03).
- Given a source URL on linkedin.com or lnkd.in When inserted or fetched Then the database rejects it and the fetch layer refuses it; and across the whole test suite the network recorder shows no request to those hosts (GC-G1).
- Given a claim whose quote is not found on the live page When the quote checker runs Then the claim is marked not usable, and BP-07 can rely on that flag to block queuing (GC-F4).
- Given a quote present only in hidden text, alt text or boilerplate, or shorter than 6 words When checked Then it is rejected (AI-40).
- Given smart quotes, non-breaking spaces or soft hyphens that differ between quote and page When checked Then the quote still matches (WEB-30).
- Given a bot challenge page, an empty JavaScript shell or a soft-404 When fetched Then the result is "couldn't read" with the reason, and no fact can cite it (WEB-09, WEB-10, WEB-23).
- Given no EDGAR User-Agent setting When an EDGAR request starts Then it refuses with a plain message; Given a Companies House 429 Then the requester waits out the window.
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-03b-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-03b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 7/7 — pasted output.
- Bug-register rows for BP-03b (home + also) with a passing test: 100% — `bugs_for.py BP-03b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-03b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
