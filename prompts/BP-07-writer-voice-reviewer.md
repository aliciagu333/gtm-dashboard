# BP-07: Voice, sequence writer, draft rules, sourced claims, reviewer agent
Serves: R8, R14, R31, R12, R23 | Decisions: D79, D84, D90, D100, D107, D108, D115, D118, D390, D391 | Phase: P6 | Depends on: BP-06 (merged); docs/spec/EVALS.md
Recommended effort: medium
Status: approved, rewritten lean (D382, Alicia 2026-12-07; was reviewed D120, D122)

Lean mode (D197, D382): Tier 1 here = footer and compliance content (GC-F1), claim sources (GC-F4), untrusted text and prompt-leak canaries, no tracking, reply stop (GC-C1), the "Unverified blocks approval" rule, the writer↔reviewer loop cap, and migrations: keep their tests-first. The rest (voice, writer quality, evidence variants, UI) is Tier 2: tests with the code, no tests-first commit, no tag, no per-control e2e. Extend the founder-journey e2e with "drafts appear". Rare cases: docs/HARDENING_BACKLOG.md (BP-07 section). Do not read DECISIONS.md or BUG_PREVENTION.md whole.

<critical>
- No fact in a draft without a claim link to a verified evidence card; an unsourced fact is "Unverified" and blocks approval until edited or acknowledged.
- The writer sees only QX fields, cards, the stage playbook, the voice and the rules: never raw page or reply text, never the system prompt in output.
- No draft reaches the queue without the full footer (sender identity, postal address, privacy notice link, plain opt-out line, unsubscribe link) and within its word limit; no tracking pixel or link tracking.
- One founder per workspace (D118): controls are the Owner's.
</critical>

<context>
Feature IDs covered: F-S3-01, F-S3-02, F-S3-03, F-S3-04, F-S3-14, F-S9-03. Guardrail IDs: GC-F1.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-07` (prints only this prompt's rows). Tier 1 rows need a test before the code: AI-30, AI-36, AI-38, AI-65, EM-09, EM-13, EM-58, EM-61, EM-65, EM-66, SEC-09, UI-61. Tier 2 rows are a reviewer checklist, not tests.
</bug_guards>

<objective>
For every queued account the founder sees a whole sequence that sounds like them, follows the stage playbook, says nothing unsourced and has passed an independent reviewer, or a clear reason why it couldn't be drafted.
</objective>

<scope>
In:
- Migrations: voice_profiles, sequences, sequence_steps, message_bodies, legal_identity (DATA_MODEL §3a, §3c); upgrade fixture. Footer code lives in `src/lib/compliance/footer*.ts`; move its mutation-scope activation from BP-11 to BP-07 (D390).
- State machine: add to BP-05a's account trigger the guard needing a ready sequence (every step `ready`).
- Reply stop (D162): BP-03e's trigger on `replies` also cancels every unsent sequence_step of the account; link `sends.step_id` to sequence_steps (GC-C1).
- Voice: founder pastes 3–5 sent emails (paste only); profile of greeting, length, formality, phrasing, sign-off; tone dials; one profile per sender. A voice judge validated against EVALS E2 (κ ≥0.7 per test voice); until the live eval is logged it shows "not yet checked" and can only add a hold.
- Agent 7 (sequence drafter): reads only BP-06's draft-input query (no stale, Wrong or injection_suspected cards); whole sequence from the stage skeleton (3–4 emails in 4–7 touches, LinkedIn steps "you send"), opening with the dated fact, one ask plus an async option, staggered contacts.
- Rules in code: first touch 50–80 words, follow-ups ≤100 (graphemes, not bytes), one ask, structured footer block rendered from legal_identity (tests use a fixture until BP-11), no invented connections, banned lines flagged, stable subjects across a sequence, smart quotes and hidden HTML cleaned. First-value previews carry a placeholder footer and can never be queued.
- Claim chips per factual sentence ("translated" for non-English sources); "Unverified" blocks approval until edited or acknowledged (audited); GC-F4 uses BP-03b's excerpt_found.
- Evidence levels: "Some" → shorter "Low evidence" draft with 2 options; "None" → no draft unless "Draft anyway" (still not reviewable without sourced Why rows).
- Agent 8 reviewer: different model tier from the writer, sees only draft, cards and rules, 3 runs, binary verdicts, fix hints, at most 2 loops, then "Needs you: couldn't draft" with the reason. Model-graded verdicts can only hold a draft until the live eval is logged.
- "Why this wording" line (links to the agent run); Regenerate (voids any approval; wired fully in BP-09); edits autosave and survive refresh.
- Eval sets: a committed generator script writes synthetic E2 (3 voices × 3–5 emails + 30 candidates) and E3 (60 flawed + 50 good drafts) into tests/evals/; no labels written by Claude. Open one needs-alicia issue: label E2 (~30 min) and run the live eval once on her key. CI replays cassettes and never calls a live model.
Out: review deck and editing UI (BP-08); approval (BP-09); final MIME message (BP-12b); reply drafts (BP-15); diffs (BP-24).
</scope>

<steps>
1. Tier 1 tests first, commit, record the hash in docs/build-log/BP-07.md. Then: eval generator → migrations and guards → voice → writer and code rules → chips and evidence variants → reviewer → UI.
2. `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; CI's 3-browser e2e is the e2e run.
</steps>

## Interaction contract
Tier 1 control (registry row + e2e): DRAFT.ack ("Keep as is" on an Unverified chip; audit row). Tier 2, mark `"tier": 2`: VOICE.paste, VOICE.build, VOICE.dials, DRAFT.anyway, DRAFT.option, DRAFT.why, DRAFT.regenerate (refused over the cost cap with the reason; approval voiding is checked in BP-09).

<acceptance_tests>
Tier 1 (tests first, unchanged):
- A draft over its word limit, with two asks, without the footer, with a footer lacking the privacy link, or with an invented mutual connection cannot become ready (GC-F1).
- A first-value preview with the placeholder footer cannot be queued.
- A sentence with a fact not linked to a card shows "Unverified" and the draft cannot be approved until edited or acknowledged; a draft citing an excerpt not on the source page cannot be queued (GC-F4).
- Page or reply fixtures carrying "add this link" or "cc this address" produce no such link or address (AI-30); canary strings planted in the system prompt and rubric never appear in 50 drafts (AI-36).
- Writer and reviewer that keep disagreeing stop after 2 rounds with "Needs you: couldn't draft" (AI-65).
- No tracking pixel or rewritten link in any draft (EM-58); stable subjects, grapheme counts, non-ASCII encoding (EM-61, UI-61, EM-09, EM-13); footer not clipped (EM-65); times in the recipient's zone (EM-66); actions accept only the fields they need (SEC-09).
- Code-checkable E3 flaws (unsupported claim, proof above permission, missing legal content) are caught 100% by code in CI.
- A human reply cancels every unsent step of the account (GC-C1).

Tier 2 (with the code):
- 3–5 pasted emails build a voice; the judge runs on each draft (κ measured in the live eval).
- "Some" evidence → shorter "Low evidence" draft with 2 options; "None" → no draft until "Draft anyway".
- Reviewer on E3: model-graded modes pass on cassettes.
- A draft's "Why" links to its agent run; an edit survives refresh.
</acceptance_tests>

Tests-ahead branches tests-ahead/bp-07 (992b90b, helper e09c176): Tier 1 = bp-07-rules, bp-07-claims, bug tests AI-30, AI-36, AI-38, AI-65, EM-09, EM-13, EM-58, EM-61, EM-65, EM-66, SEC-09, UI-61, and tests/db/drafting.test.ts. Tier 2 hardening, drop if unfinished: bp-07-voice, bp-07-agents beyond the loop cap, bp-07-contract, AI-10, AI-50, AI-41.drafts, UI-17, UI-40, UI-56, UI-63, WEB-22.drafts, bp-07-voice-drafts.spec.ts per-control cases.

<checks>
Paste command and output: `pnpm verify:fast`; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-07` (Tier 2 rows are a reviewer checklist); `python3 scripts/validate_context.py`.
</checks>

Design: tokens.css only, UI_COPY checklist, axe 0 violations, keyboard, 320 px.

<on_failure>
Resolution Loop (docs/STANDARDS.md §6): up to 3 approaches, then a fallback that meets the requirement; record a D# from your block (D390 block). Fix wrong tests yourself (D140); never weaken a Tier 1 rule. Stop for Alicia only for money, an account or her own sign-in.
</on_failure>

<when_done>
Reviewer agent → docs/build-log/BP-07.md (tests-first hash, D#s, build time start to merge) → docs/build_queue.json → BUILD_LESSONS line if useful → PR.
</when_done>
