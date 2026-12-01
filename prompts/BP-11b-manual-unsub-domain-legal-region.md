# BP-11b: Manual send path, unsubscribe link and page, domain checks, legal identity, setup tracker, region
Serves: R9, R23, R24 | Decisions: D66, D99, D101, D107, D108, D109, D115 | Phase: P6 | Depends on: BP-11a (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Nothing can send until the legal identity is complete, the domain passes its checks (app path) and the region is known (GC-F2, GC-E3, GC-F3). This prompt builds those checks; BP-12a's canSend enforces them.
- Unsubscribe works forever and is never triggered by a scanner: GET and HEAD change nothing; only the one-click POST or the page's button suppresses (GC-D6).
- Region is never inferred by the AI: it comes from a sourced fact or the Owner; unknown blocks and asks (D108).
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/SCREENS_SPEC.md §2 Setup steps 6 (manual choice), 8 (Sending health), 9 (Legal; booking link is BP-16), §1 item 2 Blockers
- docs/spec/DATA_MODEL.md §3a legal_identity, §3d (unsubscribe_tokens, opt_out_events), §5 suppress()
- docs/spec/GUARDRAILS_CODE.md GC-E3, GC-F2, GC-F3, GC-D6; RFC 8058 (one-click unsubscribe); docs/DECISIONS.md D108
Feature IDs covered: F-S4-01 (Must), F-S4-07, F-S4-08, F-S4-09. Guardrail IDs enforced: GC-E3, GC-F2, GC-F3, GC-D6.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-11b`. Every printed row becomes a test, committed and tagged before the code. Key rows:
- EM-40, EM-41, EM-42, EM-43, SEC-14: GET and HEAD never suppress; the one-click POST accepts both form encodings with no cookie, no redirect and 200; signed tokens that never expire; List-Unsubscribe and List-Unsubscribe-Post exactly per RFC 8058 plus a visible body link.
- EM-14, EM-15: From must be the authorized address or a verified alias; Reply-To equals From unless the Owner sets otherwise.
- EM-51, EM-52, EM-53, EM-54, EM-55: domain checks resolve SPF includes (permerror), confirm DKIM signing from a received message (≥1024-bit), judge DMARC alignment correctly, and show N/A for gmail.com senders.
- SEC-49: the privacy policy and data-use notice name the mail provider and what it processes.
- Re-test: AI-45 (no AI-guessed region), UI-69 (IANA time zones), EM-67 (region legal content), UI-57 (copy fallback).
</bug_guards>

<objective>
A founder who doesn't want to connect anything can copy and send each email themselves with every legal line in place, and every founder sees, in plain words, whether their domain, legal details and recipients' regions are ready before anything can send.
</objective>

<scope>
In:
- Migrations: legal_identity (create, or extend if an earlier prompt created it), unsubscribe_tokens, opt_out_events; `suppress()` writing the global suppression (BP-13 adds cancellation everywhere and the 48 h check).
- Manual path (F-S4-01 Must): "Copy and send yourself" as a full path; copied text always includes sender identity, postal address, the privacy line, opt-out line and unsubscribe link; "Copy email", "Mark sent" (recorded on the step; BP-12a routes it through the caps) and "They replied" per item; no Google Cloud steps needed.
- Unsubscribe (GC-D6): signed token per person and workspace; the header one-click POST suppresses at once; the footer link opens a page with one "Unsubscribe" button; works forever; rate-limited; no login; route excluded from auth middleware.
- Sending-health step (F-S4-07, GC-E3): SPF, DKIM, DMARC checked and explained in plain words ("Your email passes" / "Needs 1 fix"), registrar-specific steps, "Send these steps to whoever set up your website", the separate-domain recommendation and a 14–28-day warm-up task; app sending blocked until they pass, manual path warned only.
- Legal identity (F-S4-08, GC-F2): sender name, legal entity, postal address, privacy-notice URL (template offered), retention period (default 12 months).
- Setup tracker: domain, authentication, reply capture, voice, ICP, region rules and identity, each blocker linking to its fix.
- Region (F-S4-09, GC-F3): per person from a sourced fact or the founder; unknown asks the Owner "Where is {name}?"; rule table for US, UK (sole traders need consent), EU (notice, no pixel, including every EU state, not just the large ones) and Canada (CASL proof), plus "Other" handled as the strictest rule; the gate check itself runs in BP-12a's canSend.
- Privacy-policy and data-use notice text naming the mail provider and what it processes (SEC-49).
Out (do NOT do): caps and sending (BP-12a/12b); cancellations across workspaces, bounces and health (BP-13); booking link (BP-16).
Be ambitious inside the scope: a domain with two SPF records, a DKIM key published but not signing, a personal Gmail, scanners hitting every link, a POST from Gmail with no cookies.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-11b` row as failing tests; commit and tag `bp-11b-tests-first`. → Gate: all fail for the right reason.
2. Manual path: copy text builder with every legal line, Copy / Mark sent / They replied. → Gate: F-S4-01 tests pass.
3. Unsubscribe tokens, header POST endpoint, footer page, rate limits, suppress(). → Gate: GC-D6 and scanner tests pass.
4. Domain checks with plain-language results and warm-up task. → Gate: each DNS fixture gives the right verdict.
5. Legal identity, setup tracker. → Gate: GC-F2 tests pass.
6. Region field, rule table and question. → Gate: GC-F3 tests pass, including passing cases.
7. Privacy text naming the provider; accessibility. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| INBOX.manual | "Copy and send yourself" | Owner | Inbox step | Chooses it | Manual path explained; tracker shows the daily check | Workspace send mode = manual; audit row | – |
| MANUAL.copy | "Copy email" on an approved item due today | Owner (the sender on the manual path) | Approved item due; today's reply check answered | Presses it | "Copied" and "Open your email app"; selectable text shown | Step to_paste → copied; audit row | Clipboard blocked: selectable text with "Copy failed, select and copy"; check unanswered: disabled with the reason |
| MANUAL.mark_sent | "Mark sent" | Owner | Item copied | Presses it | Item shows Sent; "today x of cap" | Step marked sent_manual with time; audit row (BP-12a counts it) | Cap reached (after BP-12a): "Today's limit reached, send tomorrow" |
| MANUAL.replied | "They replied" | Owner | Item sent manually | Pastes the reply and saves | Reply shown; account stopped | replies row source = manual; unsent steps cancelled; audit row | Empty paste: "Paste their reply so we can read it" |
| UNSUB.page.confirm | "Unsubscribe" on the public page | Anyone with the link | Page opened (GET changes nothing) | Presses it | "You won't hear from {company} again" | suppress(); opt_out_event; audit row | Bad token: generic page, nothing changed; rate-limited: retry message |
| HEALTH.recheck | "Check again" on the domain step | Owner, Admin | Domain checked | Presses it | Plain verdict per record | sending_domains spf/dkim/dmarc updated | DNS lookup fails: "Couldn't reach DNS, try again" |
| HEALTH.share | "Send these steps to whoever set up your website" | Owner, Admin | Needs a fix | Presses it | Copyable steps or an email draft for the founder to send | None (founder sends it) | – |
| LEGAL.save | Legal identity form + Save | Owner, Admin | Legal step | Fills and saves | Tracker item done | legal_identity row; audit row | Missing field: message tied to it |
| TRACKER.item | Each setup-tracker item | Owner, Admin | Tracker shown | Presses its fix link | Goes to that step | None | – |
| REGION.ask | "Where is {name}?" agent question (US / UK / EU / Canada / Other) | Owner | Region unknown at send time | Answers | Question closes; send can proceed if the gate allows | people.region with source = owner; audit row | Expired: send stays blocked |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a founder who chooses "Copy and send yourself" When they copy their first email Then the text includes sender identity, postal address, the privacy line, opt-out line and unsubscribe link, and no Google Cloud steps were needed (F-S4-01).
- Given a copied item When the Owner presses "Mark sent" Then the step shows Sent with its time and an audit row; When they press "They replied" and paste text Then a manual reply is stored and the account's unsent steps are cancelled (F-S4-01).
- Given an email sent 61 days ago When its page's button is pressed Then the person is suppressed; Given only GET or HEAD requests Then nothing changes (GC-D6, EM-40).
- Given a one-click POST with multipart or url-encoded body and no cookies Then 200, no redirect, suppressed; Given a tampered token Then 400 and no change (EM-41, EM-42).
- Given a domain without DKIM signing When app sending is checked Then it is blocked with a plain reason; the manual path shows a warning only (GC-E3, F-S4-07).
- Given an 11-lookup SPF record, two SPF records, a 512-bit DKIM key, or unaligned DMARC Then each shows "Needs a fix" with the plain reason; Given a gmail.com sender Then DNS checks show N/A (EM-51…EM-55).
- Given missing legal identity When anything is checked for sending Then it is blocked and the tracker links to the fix (F-S4-08, GC-F2).
- Given a first touch with a subject starting "Re:" or "Fwd:" Then it is blocked (GC-F2).
- Given a Canadian recipient without CASL proof Then blocked; Given a UK sole trader without consent Then blocked; Given an unknown region Then blocked and the Owner is asked "Where is {name}?" (F-S4-09, GC-F3).
- Given a US recipient Then the region check passes with no notice; Given a Canadian recipient with CASL proof recorded Then it passes; Given a recipient in Portugal (an EU state outside the big five) Then the EU notice is added and no pixel, exactly as for Germany (F-S4-09, GC-F3).
- Given the privacy policy and data-use notice Then both name the mail provider and what it processes (SEC-49).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-11b-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-11b --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 11/11 — pasted output.
- Bug-register rows for BP-11b (home + also) with a passing test: 100% — `bugs_for.py BP-11b --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-11b-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
