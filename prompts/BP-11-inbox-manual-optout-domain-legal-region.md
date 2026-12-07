# BP-11: Inbox step, manual path, unsubscribe by email link, domain checks, legal identity, setup tracker, region
Serves: R9, R23, R24 | Decisions: D66, D99, D101, D107, D108, D109, D118, D440 | Phase: P6 | Depends on: BP-10 (merged)
Recommended effort: high (compliance, opt-out and send readiness are Tier 1)
Status: lean rewrite (Alicia's lean build mode, 2026-12-07, D449). Rare cases moved to docs/HARDENING_BACKLOG.md. Follow docs/TESTING_TIERS.md (D197).

## Objective
<objective>
A founder who connects Gmail, or chooses to copy and send each email themselves, sees in plain words whether their domain, legal details and recipients' regions are ready, and every email has a working opt-out.
</objective>

## Tier 1 rules this touches (verbatim)
- GC-A8: v1 has one founder: the sending mailbox must be the signed-in founder's own Gmail (or a verified alias).
- GC-D6: the unsubscribe link is a `mailto:` link with a fixed subject plus "reply STOP"; opt-outs are caught by the reply check and processed at once.
- GC-E3: app sending needs SPF/DKIM to pass and DMARC to align (the manual path is warned only).
- GC-F2: From and Reply-To are accurate. No "Re:" or "Fwd:" on a first touch. Nothing sends until the legal identity is complete.
- GC-F3: EU/UK get the notice and no pixel; UK sole traders need consent; Canada needs CASL proof; every EU member state is treated alike (notice, no pixel; D108, test 14 wins over any older 'block until researched' wording). Other = strictest. Unknown region blocks the send and asks the Owner "Where is {name}?" (US / UK / EU / Canada / Other) unless a sourced fact sets it. Region is never guessed by the AI (D108).
- Nothing can send until legal identity is complete, the domain passes (Gmail path) and the region is known; BP-12a's canSend enforces these checks, this prompt builds them. Never send a real message: "Send a test to myself" uses BP-09's founder-own-address sender, never `canSend`, and can never address a `people` row.

## Build
- Migrations (with upgrade fixtures): `opt_out_events`; `sending_domains` (domain, spf, dkim, dmarc verdicts with plain reason, dkim_selector, signing_confirmed_at, checked_at; D440); confirm `people` has region, uk_sole_trader, casl_proof_claim_id. `suppress()` writes suppression_global (BP-13 adds cancellation everywhere).
- Inbox step: "Connect Gmail" (BP-03e consent) or "Copy and send yourself". Sending address must equal the signed-in Gmail or a verified alias (`users.settings.sendAs.list` with `verificationStatus` accepted, via the existing `gmail.readonly` scope).
- Manual path uses existing step statuses: approved and due → `to_paste` → `pasted` ("Copy email") → `marked_sent` ("Mark sent", time stored) ; "They replied" stores a manual reply. Copied text includes sender identity, postal address, privacy line, opt-out line and mailto unsubscribe link. No Google Cloud steps.
- Opt-out: `List-Unsubscribe: <mailto:{founder}?subject=unsubscribe>` plus visible "Reply STOP or click unsubscribe"; the BP-03e reply check recognises the subject and STOP / "remove me" / unsubscribe by code (no AI), including in Spam, and calls `suppress()`, which cancels scheduled, preflight, to_paste and pasted steps.
- Sending-health step: SPF, DKIM, DMARC through the BP-03e DNS-over-HTTPS helper, plus DKIM confirmed from a test message the founder sends to themselves (read DKIM-Signature d= and s=, check d= aligns with From, look up the selector key; no signature visible = "Couldn't confirm signing", never a pass). Plain verdicts ("Your email passes" / "Needs 1 fix"), generic fix steps, "Send these steps to whoever set up your website". Gmail path blocked until passing, manual path warned only; gmail.com senders show N/A.
- Legal identity form (GC-F2) and a setup tracker (domain, authentication, reply capture, voice, ICP, region rules, identity, Claude key, backup), each blocker linking to its fix.
- Region from a sourced fact or the founder, rule table as above. Privacy text extends the BP-09b privacy page (no second copy) and the data-use notice, naming Anthropic (AI, with the founder's key) and Google (Gmail, Drive), what each processes, and that the makers receive nothing (SEC-49).
- Contract rows (all Tier 1 except TRACKER.item): INBOX.manual, MANUAL.copy (also builds the daily "Any replies to these?" check; the tracker shows it; clipboard blocked: selectable text with "Copy failed, select and copy"; reply check unanswered: disabled with the reason), MANUAL.mark_sent (cap message after BP-12a: "Today's limit reached, send tomorrow"), MANUAL.replied (empty paste: "Paste their reply so we can read it"), HEALTH.recheck (DNS failure: "Couldn't check right now, try again", never a pass), HEALTH.testmail, HEALTH.share, LEGAL.save (missing field message), REGION.ask (expired: send stays blocked). TRACKER.item is navigation only: add `TRACKER` to `tier2Patterns` with D449.

## Must work
<acceptance_tests>
1. Copy and send yourself: the first copied email has sender identity, postal address, privacy line, opt-out line and unsubscribe link, with no Google Cloud steps (F-S4-01).
2. "Mark sent" shows Sent with its time and an audit row; "They replied" with pasted text stores a manual reply and cancels the account's unsent steps (F-S4-01).
3. A sending address that is not the signed-in founder's Gmail or a verified alias is refused (GC-A8, EM-14).
4. An email built for sending carries a `List-Unsubscribe` mailto header and a visible "Reply STOP or click unsubscribe" line (GC-D6, EM-43).
5. A reply with subject "unsubscribe", or saying "STOP", "remove me" or "unsubscribe" (Inbox or Spam) suppresses the person by code at the next reply check without AI, and later sends are refused (GC-D6, EM-71).
6. A test message with no DKIM-Signature, or d= not aligned with From, or a missing selector key: Gmail-path sending is blocked with a plain reason; the manual path warns only (GC-E3, F-S4-07).
7. An 11-lookup SPF record, two SPF records, a 512-bit DKIM key, or unaligned DMARC each show "Needs a fix" with the plain reason; a gmail.com sender shows N/A (EM-51…EM-55).
8. "Send a test to myself" has only the signed-in founder's address as recipient, and a test that tries any address in `people` is refused by the sender (D118, D440).
9. An opt-out for a person whose manual email is `pasted` cancels that step (GC-D6, GC-J2).
10. A DNS-over-HTTPS failure shows "Couldn't check right now", never a pass (BR-10).
11. Missing legal identity blocks anything checked for sending and the tracker links to the fix (F-S4-08, GC-F2).
12. A first touch with a subject starting "Re:" or "Fwd:" is blocked (GC-F2).
13. A Canadian recipient without CASL proof is blocked; a UK sole trader without consent is blocked; an unknown region is blocked and asks "Where is {name}?" (F-S4-09, GC-F3).
14. A US recipient passes with no notice; a Canadian with CASL proof passes; a recipient in Portugal gets the EU notice and no pixel, exactly as Germany (GC-F3).
15. The privacy text and data-use notice name Anthropic and Google and what each processes, and say the makers receive nothing (SEC-49).
16. Every Tier 1 control in the contract changes screen and data as its row says (BR-2).
</acceptance_tests>

## Out of scope
Caps and sending (BP-12a/12b); cancellation everywhere, bounces, health (BP-13); booking link (BP-16). Moved to docs/HARDENING_BACKLOG.md: registrar-specific fix steps, separate-domain advice, 14–28-day warm-up task, the "not received in 5 minutes" test-mail detail, alias edge cases beyond test 3.

## Checks
<checks>
Tier 1: write the Tier 1 tests (the 16 above plus every `bugs_for.py BP-11` Tier 1 row: EM-14/15 (Reply-To equals From), EM-43, EM-51…55, EM-71, SEC-49, re-tests AI-45, UI-69, EM-67, UI-57) before the code and record the tests-first commit hash in docs/build-log/BP-11.md (no tag). `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; `python3 scripts/bugs_for.py BP-11 --check`. CI runs the 3-browser e2e. Tests-ahead branch `tests-ahead/bp-11` exists and is Tier 1: use it as written, including its register-row tests; UI-65 (home BP-04a) is only a Tier 2 reviewer-checklist item here.
</checks>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-11`: Tier 1 rows need a test, Tier 2 rows are a reviewer checklist (D197). Do not read BUG_PREVENTION.md whole.
</bug_guards>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 different approaches, then a fallback that still meets the requirement) and record the conclusion as a D#. If a test or rail is wrong, fix it with evidence and a D# (D140); never weaken a safety rule.
</on_failure>
