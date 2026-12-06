# BP-26: Sending and reply extras: Outlook, other channels, bulk region, proposed slots, not-now, out-of-office delegate, no-show, referral, re-engagement
Serves: R3, R21, R22, R24, R36 | Decisions: D84, D101, D108, D109, D110, D115, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-25 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Every new path goes through the same send gate, caps, suppression and Owner approval as email; nothing here can send without approval.
- Re-contact happens only on a new dated signal and never to a suppressed person.
- Outlook requests exactly `Mail.Send` and `Mail.Read` (plus the sign-in basics MSAL adds, which grant no mail access); never `Mail.ReadWrite`, drafts or settings (EM-25 re-test). Tokens live in memory only.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S4-01, F-S4-14, F-S4-17, F-S5-04, F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11
- docs/spec/GUARDRAILS_CODE.md GC-C2, GC-C5 (re-tests); research/AG-4-replies-booking FINDINGS for reply flows
Pre-flight D590–D594 (this prompt's plan fixes). Feature IDs covered: F-S4-01 (Should: Outlook), F-S4-14, F-S4-17, F-S5-04 (Should: proposed slots), F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11. Guardrail IDs enforced: none (re-tests GC-A3, GC-C2, GC-C5, GC-D3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-26`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Outlook through the same mail adapter re-runs every BP-03e to BP-13 mail row against an Outlook fake. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Founders on Outlook, founders who sell through events and intros, and agencies get the same safe flow — and every reply type has a sensible next step that respects the prospect.
</objective>

<scope>
In:
- Migrations (D590; no `tasks` or tracker table exists in DATA_MODEL or an earlier prompt, and BP-03e created `mailboxes` and `sends` without provider columns, D162), each with constraints and an upgrade fixture (BP-01a): `tasks` (kind not_now / no_show_slots / ooo_delegate / referral / re_engage, account_id, person_id, due_at, status, source_ref; unique (kind, source_ref) so a job re-run never doubles a task); `track_items` (track, item key, done_at, next step) for the other channels; `mailboxes.mail_provider` (gmail default / outlook); provider-neutral send columns (`sends.provider_message_id`, `provider_thread_id` replacing `gmail_message_id` and `thread_id`, every reader updated, CC-10); a `reply_checks` kind `outlook` carrying Graph's delta link. DATA_MODEL §3c/§3d are updated with this pre-flight.
- Outlook (F-S4-01 Should) through one mail adapter interface: if BP-03e shipped only a concrete Gmail adapter, step 1 extracts the interface and runs one contract suite against both fakes (SEC-48). Microsoft sign-in with MSAL.js (authorization code with PKCE, popup flow, authority `common` so work and personal accounts both work, token cache in memory), a free Microsoft Entra app registration, Mail.Send + Mail.Read only. Graph assigns the Internet Message-ID and accepts only `x-` custom headers (at most 5), so Outlook sends MIME through `sendMail` and, whatever Exchange does to Message-ID, every send carries our `X-GTM-Id`; proof of send and the pre-send duplicate check scan recent Sent Items for that header (proof_source sent_folder). Replies come from the Inbox and Junk Email folders by delta query; an expired delta link triggers a full scan since the last good check (EM-73 re-test). Outlook has no app-closed Reply watcher in v1: the app says so in plain words, and the fresh check before every send (EM-69) stays mandatory. Spike (BR-11): on a real Outlook.com mailbox confirm the header and Message-ID survive and Sent Items shows the message within 2 minutes; the result is logged and, if it fails, the fallback (match by recipient, subject and sent time) is a D# (type: resolution).
- CSP and allowlists (D591): the tests-first commit amends the locked SEC-50 allowlist test and `CONNECT_SRC` by exactly `https://login.microsoftonline.com` and `https://graph.microsoft.com` (no wildcard; the popup flow needs no `frame-src` change), and the CI request allowlist in `tooling/checks/site.mjs`, with the reason recorded in the D#: the specs now require Outlook, so the test is updated to the spec, not to the code. The scope lint allows only the Outlook adapter to call those hosts. The SEC-50 e2e (XSS payload, CSP report count 0) is re-run on the production build with MSAL loaded, including Trusted Types. MSAL is a new dependency: pinned, release-age and allowlist rules apply (CC-07, D127).
- **Human task (Alicia), parallel, never blocking the merge:** register the free Entra app and (if she wants work accounts) see whether publisher verification is needed; the click-by-click guide is part of this prompt. Everything is built and tested against the Outlook fake first; the only thing waiting on her is the live spike, tracked in a `needs-alicia` issue with one plain sentence. If Entra, publisher verification or any Microsoft program asks for a card or payment, stop that step and ask (R37).
- Other channels in the setup tracker (F-S4-14): warm intros, events and dinners, group chats, demo slots, each with its own checklist and next step, stored in `track_items`.
- Bulk set recipient region (F-S4-17): the same action and region-gate function as BP-11's single edit, never a second code path; the AI never guesses a region (D108); a change that adds a required notice to a person with unsent approved steps blocks those steps until the Owner re-approves (GC-A2).
- Two proposed slots in meeting-request drafts (F-S5-04 Should): the founder picks 2 times from their own calendar; they are shown and written in the prospect's time zone, which the founder confirms on the person (a missing zone shows the slots in the founder's zone with "their zone unknown", never guessed from region); DST-safe; inside the prospect's work hours (BP-12b rules). No availability API, no new host or token.
- Not-now (F-S5-05): a `tasks` row with a window of 30–45 days (default 30); touch only on a new dated signal, at most every 30–45 days, inside the window re-contact is refused by the same gate that guards re-engagement.
- Out-of-office (F-S5-06): BP-15 already pauses until return + 2 days (7 without a date); this prompt adds delegate capture as a suggested new contact (never created or emailed without the Owner's confirmation, suppression checked).
- No-show (F-S5-07): founder marks or the app detects (BP-16) a missed meeting; the app creates a task and a draft offering 2 new slots within 48 hours, for approval. Jobs run only while the app is open, so "within 1 hour" means within 1 hour of the missed start while the app is open, otherwise at the next open, before anything else is sent (JOB-44).
- Referral (F-S5-08): thank, ask permission, and the referred person becomes a top-priority account the same day (`accounts.top_priority_reason = referral`, from BP-25); a referred person already suppressed is refused with the reason and nothing is created.
- Re-engagement (F-S5-11) for closed-lost and finished sequences on a new dated signal only (GC-C5), through DATA_MODEL's `lost or ended sequence → watch` transition (≥90 days, never if suppressed); the 30–45 day not-now window and the 90-day rule are separate checks and both must pass.
Out (do NOT do): automatic sends of any kind; an Outlook reply watcher; a second send path.
Be ambitious inside the scope: an Outlook tenant blocking apps (consent or admin-approval error), a delta link that expired, a not-now reply then a new funding round a week later, a referral to someone already suppressed, a no-show found at 3 am while the app was closed, and a region change on a person with approved steps.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-26` row, including the SEC-50 amendment and the whole BP-03e–BP-13 mail suite parameterised over an Outlook fake with fault injection; commit and tag `bp-26-tests-first`. → Gate: all fail for the right reason.
2. Migrations and upgrade fixtures; mail adapter interface; Outlook through the adapter. → Gate: BP-03e–BP-13 mail rows pass against the Outlook fake.
3. Human task and spike (see scope): `needs-alicia` issue opened with the guide; live spike logged when she has done it. → Gate: issue open; nothing else waits.
4. Other channels, bulk region, proposed slots. → Gate: slots shown in the prospect's zone.
5. Not-now, OOO delegate, no-show, referral, re-engagement. → Gate: windows and signal rules hold.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| INBOX.outlook | "Connect Outlook" | Owner | Inbox step | Completes consent | Connected | Mailbox row (mail_provider outlook); token in memory only (never stored or backed up) | Tenant blocks apps or needs admin approval: plain message and the manual path offered |
| INBOX.outlook.off | "Disconnect Outlook" | Owner | Outlook connected | Presses it | Back to the inbox step | Mailbox paused; queued sends blocked; audit row | – |
| TRACK.channel | Channel track checklist items | Owner | Setup tracker | Ticks an item | Next step shown | Tracker saved | – |
| REGION.bulk | "Set region" on selected rows | Owner | Rows selected | Picks a region | Rows updated | people.region; audit row | Mixed selection with suppressed people: they are skipped and named |
| NOTNOW.task | Not-now task actions | Owner | Not-now reply | Opens or edits the date | Task shows the window | Task row | Inside the window without a signal: re-contact refused |
| SLOTS.pick | "Pick 2 times" in a meeting-request draft | Owner | Draft open | Picks 2 times | Both shown in the prospect's zone | Draft body updated; a changed body voids any approval | Zone unknown: shown with "their zone unknown" |
| OOO.delegate | "Add {name} as a contact" | Owner | Out-of-office with delegate | Confirms | Contact suggestion saved | people row only after confirm; audit row | Suppressed: refused with the reason |
| REENGAGE.add | "Re-engage" | Owner | Closed-lost or finished account | Presses it | Back to watch with the signal shown | Transition with reason; audit row | No dated signal or inside 90 days or suppressed: refused with the reason |
| NOSHOW.slots | "Offer 2 new times" draft | Owner | No-show recorded | Reviews the draft | Draft with 2 slots in their zone | Draft needing approval | – |
| REFERRAL.accept | "Add referred person" | Owner | Referral reply | Confirms permission was asked | New top-priority account | Account and person rows | Suppressed person: refused with the reason |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given an Outlook mailbox Then it connects through the adapter with Mail.Send + Mail.Read only (plus sign-in basics), token in memory only, and passes the same send, capture, health, duplicate-send and expired-checkpoint tests as Gmail against the Outlook fake (F-S4-01).
- Given the CSP and the CI allowlist Then they contain exactly the two Microsoft hosts added, no wildcard, and the SEC-50 e2e passes with MSAL loaded (SEC-50 re-test).
- Given each other channel Then it has its own checklist and next step in the tracker (F-S4-14).
- Given 20 selected rows including a suppressed person Then one action sets their region, the suppressed one is skipped and named, and the result equals 20 single edits (F-S4-17).
- Given a meeting request Then the draft offers 2 slots in the prospect's time zone across a DST change, and says so when the zone is unknown (F-S5-04).
- Given a not-now reply Then re-contact is blocked inside 30–45 days unless a new dated signal fires, and then only once per window (F-S5-05).
- Given an out-of-office with a delegate named Then the sequence pauses to the return date and the delegate is suggested, not created (F-S5-06).
- Given a missed meeting Then a task with 2 new slots within 48 hours appears within 1 hour while the app is open (otherwise at the next open, before any send), as a draft needing approval, and a re-run makes no second task (F-S5-07).
- Given a referral Then the referred person appears at the top of Accounts the same day, and a suppressed referral creates nothing (F-S5-08).
- Given a closed-lost account Then it re-enters the queue only with a dated new signal at least 90 days on, never if suppressed (F-S5-11).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-26-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-26 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 10/10 — pasted output.
- Bug-register rows for BP-26 (home + also) with a passing test: 100% — `bugs_for.py BP-26 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-26-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
