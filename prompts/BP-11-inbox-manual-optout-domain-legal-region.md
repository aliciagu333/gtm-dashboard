# BP-11: Inbox step, manual path, unsubscribe by email link, domain checks, legal identity, setup tracker, region
Serves: R9, R23, R24 | Decisions: D66, D99, D101, D107, D108, D109, D118 | Phase: P6 | Depends on: BP-10 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Nothing can send until the legal identity is complete, the domain passes its checks (Gmail path) and the recipient's region is known (GC-F2, GC-E3, GC-F3); this prompt builds those checks and BP-12a's canSend enforces them.
- Only the signed-in founder's own Gmail can send for their workspace (GC-A8).
- Every email carries a working way to opt out: a `mailto:` unsubscribe link with a fixed subject plus "reply STOP"; opt-outs are caught by the reply check (GC-D6, EM-71). Region is never guessed by the AI (D108).
- v1 has one founder per workspace (D118): every control here is the Owner's.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/SCREENS_SPEC.md §2 Setup steps 6 (Inbox), 8 (Sending health), 9 (Legal; booking link is BP-16), §1 item 2 Blockers
- docs/spec/GUARDRAILS_CODE.md §0, GC-A8, GC-D6, GC-E3, GC-F2, GC-F3; docs/spec/DATA_MODEL.md §3a legal_identity, §3d opt_out_events
- docs/design/FEATURES.md F-S4-01, F-S4-07, F-S4-08, F-S4-09; ARCHITECTURE_V2_INTEGRITY §6 (footer and opt-out row)
Feature IDs covered: F-S4-01 (Must), F-S4-07, F-S4-08, F-S4-09. Guardrail IDs enforced: GC-A8, GC-E3, GC-F2, GC-F3, GC-D6.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-11`. Every printed row becomes a test, committed and tagged before the code. Key rows: EM-71 (mailto opt-out and STOP replies caught), EM-43 (List-Unsubscribe header with `mailto:` plus a visible body line), EM-14 and EM-15 (From is the signed-in address or a verified alias; Reply-To equals From), EM-51…EM-55 (SPF lookup count and duplicates, DKIM signing confirmed from a received message, key length, DMARC alignment, gmail.com senders show N/A), SEC-49 (the privacy text names Anthropic and Google and what each processes), re-tests AI-45, UI-69, EM-67, UI-57.
</bug_guards>

<objective>
A founder who connects Gmail — or chooses to copy and send each email themselves — sees in plain words whether their domain, legal details and recipients' regions are ready, and every email they send has a working opt-out.
</objective>

<scope>
In:
- Migrations: opt_out_events and `sending_domains` (legal_identity is created by BP-07 for the footer, D390; this prompt adds its form and the GC-F2 completeness check) (DATA_MODEL §3c: domain, spf, dkim, dmarc verdicts with the plain reason, dkim_selector, signing_confirmed_at, checked_at; no prompt created it before, D440; BP-12a adds its pause, halt and cap columns), with constraints and upgrade fixtures; confirm `people` already has region, uk_sole_trader and casl_proof_claim_id from BP-05a and add any that are missing; `suppress()` writing to suppression_global (BP-05a's table; BP-13 adds cancellation everywhere and the 48 h check).
- Inbox step: "Connect Gmail" (BP-03e consent) or "Copy and send yourself"; GC-A8: the sending address must equal the signed-in founder's Gmail or an alias Gmail lists as verified (`users.settings.sendAs.list` with `verificationStatus` accepted, read through `www.googleapis.com` with the existing `gmail.readonly` scope, EM-14).
- Manual path (F-S4-01 Must) uses the existing step statuses, no new enum values (D440): approved and due → `to_paste` ("Copy email" shown) → `pasted` (copied) → `marked_sent` ("Mark sent", the time stored on the step); "They replied" stores a manual reply. Copied text always includes sender identity, postal address, privacy line, opt-out line and the mailto unsubscribe link; "Copy email", "Mark sent" (recorded on the step; BP-12a counts it against the cap) and "They replied" per item; the daily "Any replies to these?" check (blocking is BP-13, GC-D7); no Google Cloud steps needed.
- Opt-out (GC-D6): `List-Unsubscribe: <mailto:{founder}?subject=unsubscribe>` header plus a visible footer line "Reply STOP or click unsubscribe"; the BP-03e reply check recognises the subject and STOP/unsubscribe words by code (no AI) and calls `suppress()`, which cancels scheduled, preflight, to_paste and pasted steps.
- Sending-health step (F-S4-07, GC-E3): SPF, DKIM, DMARC via the BP-03e DNS-over-HTTPS helper, plus DKIM confirmed from a test message the founder sends to themselves: read its DKIM-Signature header (d= and s=) from the Sent or Inbox copy, check d= aligns with the From domain, and look up that selector's key over DNS-over-HTTPS; if no signature header is visible, "Couldn't confirm signing" with steps (never a pass); plain verdicts ("Your email passes" / "Needs 1 fix"), registrar steps, "Send these steps to whoever set up your website", separate-domain advice and a 14–28-day warm-up task; "Send a test to myself" reuses BP-09's founder-own-address sender (the notification email path, D118), not `canSend`: its recipient is always the signed-in founder's address and can never match a `people` row, enforced by BP-09's lint and database test, plus the acceptance test below; Gmail path blocked until passing, manual path warned only; gmail.com senders show N/A.
- Legal identity (F-S4-08, GC-F2) and the setup tracker (domain, authentication, reply capture, voice, ICP, region rules, identity, Claude key, backup), each blocker linking to its fix.
- Region (F-S4-09, GC-F3): from a sourced fact or the founder; unknown asks "Where is {name}?"; rule table: US; UK (sole traders need consent); EU (notice, no pixel, every member state); Canada (CASL proof); Other = strictest.
- Privacy text (SEC-49): extends the BP-09b privacy page (no second copy) and the data-use notice; names Anthropic (AI, with the founder's key) and Google (Gmail, Drive) and what each processes; the makers receive nothing.
Out (do NOT do): caps and sending (BP-12a/12b); cancellations everywhere, bounces and health (BP-13); booking link (BP-16).
Be ambitious inside the scope: two SPF records, a DKIM key published but not signing, a personal Gmail, an alias, a STOP reply in Spam.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-11` row as failing tests; commit and tag `bp-11-tests-first`. → Gate: all fail for the right reason.
2. Inbox step and GC-A8 check. → Gate: a different sending address is refused.
3. Manual path with complete copied text, Copy / Mark sent / They replied. → Gate: F-S4-01 tests pass.
4. Opt-out header, footer line, code-only STOP/unsubscribe detection, suppress(). → Gate: GC-D6 and EM-71 tests pass.
5. Domain checks with DoH and received-message DKIM, plain verdicts, warm-up task. → Gate: each DNS fixture gives the right verdict.
6. Legal identity and setup tracker. → Gate: GC-F2 tests pass.
7. Region field, rule table and question; privacy text; accessibility. → Gate: GC-F3 tests pass (blocked and passing cases); design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| INBOX.manual | "Copy and send yourself" | Owner | Inbox step | Chooses it | Manual path explained; tracker shows the daily check | Send mode = manual; audit row | – |
| MANUAL.copy | "Copy email" on an approved item due today | Owner | Approved item due; today's reply check answered | Presses it | "Copied" and "Open your email app"; selectable text shown | Step to_paste → pasted; audit row | Clipboard blocked: selectable text with "Copy failed, select and copy"; check unanswered: disabled with the reason |
| MANUAL.mark_sent | "Mark sent" | Owner | Item copied | Presses it | Item shows Sent; "today x of cap" | Step pasted → marked_sent with time; audit row (BP-12a counts it) | Cap reached (after BP-12a): "Today's limit reached, send tomorrow" |
| MANUAL.replied | "They replied" | Owner | Item sent manually | Pastes the reply and saves | Reply shown; account stopped | replies row source = manual; unsent steps cancelled; audit row | Empty paste: "Paste their reply so we can read it" |
| HEALTH.recheck | "Check again" on the domain step | Owner | Domain checked | Presses it | Plain verdict per record | sending_domains spf/dkim/dmarc updated | DNS lookup fails: "Couldn't check right now, try again" (never a pass) |
| HEALTH.testmail | "Send a test to myself" | Owner | Gmail connected | Presses it | "Test sent — checking signature…" then the DKIM verdict | Test message to the founder's own address; audit row | Not received in 5 min: what to check |
| HEALTH.share | "Send these steps to whoever set up your website" | Owner | Needs a fix | Presses it | Copyable steps | None | – |
| LEGAL.save | Legal identity form + Save | Owner | Legal step | Fills and saves | Tracker item done | legal_identity row; audit row | Missing field: message tied to it |
| TRACKER.item | Each setup-tracker item | Owner | Tracker shown | Presses its fix link | Goes to that step | None | – |
| REGION.ask | "Where is {name}?" (US / UK / EU / Canada / Other) | Owner | Region unknown at send time | Answers | Question closes; send can proceed if the gate allows | people.region with source = owner; audit row | Expired: send stays blocked |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given a founder who chooses "Copy and send yourself" When they copy their first email Then the text includes sender identity, postal address, the privacy line, the opt-out line and the unsubscribe link, and no Google Cloud steps were needed (F-S4-01).
- Given a copied item When the Owner presses "Mark sent" Then the step shows Sent with its time and an audit row; When they press "They replied" and paste text Then a manual reply is stored and the account's unsent steps are cancelled (F-S4-01).
- Given a sending address that is not the signed-in founder's Gmail or a verified alias Then sending setup refuses it (GC-A8, EM-14).
- Given an email built for sending Then it carries a `List-Unsubscribe` mailto header and a visible "Reply STOP or click unsubscribe" line (GC-D6, EM-43).
- Given a reply with subject "unsubscribe", or a reply saying "STOP", "remove me" or "unsubscribe" (in Inbox or Spam) Then the person is suppressed by code at the next reply check, without AI, and later sends are refused (GC-D6, EM-71).
- Given a test message with no DKIM-Signature, or one whose d= does not align with From or whose selector key is missing Then Gmail-path sending is blocked with a plain reason; the manual path shows a warning only (GC-E3, F-S4-07).
- Given an 11-lookup SPF record, two SPF records, a 512-bit DKIM key, or unaligned DMARC Then each shows "Needs a fix" with the plain reason; Given a gmail.com sender Then DNS checks show N/A (EM-51…EM-55).
- Given "Send a test to myself" Then the only recipient is the signed-in founder's address, and a test that tries any address in `people` is refused by the sender (D118, D440).
- Given an opt-out for a person whose manual email is copied but not marked sent (`pasted`) Then that step is cancelled (GC-D6, GC-J2).
- Given a DNS-over-HTTPS failure Then the verdict is "Couldn't check right now", never a pass (BR-10).
- Given missing legal identity When anything is checked for sending Then it is blocked and the tracker links to the fix (F-S4-08, GC-F2).
- Given a first touch with a subject starting "Re:" or "Fwd:" Then it is blocked (GC-F2).
- Given a Canadian recipient without CASL proof Then blocked; Given a UK sole trader without consent Then blocked; Given an unknown region Then blocked and the Owner is asked "Where is {name}?" (F-S4-09, GC-F3).
- Given a US recipient Then the region check passes with no notice; Given a Canadian recipient with CASL proof recorded Then it passes; Given a recipient in Portugal Then the EU notice is added and no pixel, exactly as for Germany (F-S4-09, GC-F3).
- Given the privacy text and data-use notice Then both name Anthropic and Google and what each processes, and say the makers receive nothing (SEC-49).
- Given any control in the contract When used Then the screen and data change as its row says (BR-2).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-11-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-11 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 16/16 — pasted output.
- Bug-register rows for BP-11 (home + also) with a passing test: 100% — `bugs_for.py BP-11 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-11-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
