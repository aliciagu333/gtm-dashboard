# BP-07: Voice, sequence writer, draft rules, sourced claims, reviewer agent
Serves: R8, R14, R31, R12, R23 | Decisions: D79, D84, D90, D100, D107, D108, D115, D118 | Phase: P6 | Depends on: BP-06 (passing in docs/BUILD_LOG.md) and docs/spec/EVALS.md (exists)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Nothing in a draft may be a fact without a claim link to a verified evidence card; an unsourced fact is marked "Unverified" and blocks approval until edited or acknowledged.
- The writer sees only QX fields, cards, the stage playbook, the founder's voice and the rules — never raw page or reply text, never the system prompt in the output.
- No draft can reach the queue without the footer (sender identity, postal address, privacy notice link, plain opt-out line, unsubscribe link) and within its word limit; no tracking pixel or link tracking.
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/playbooks/WRITING_STANDARD.md rules 1–10 (product rules; rule 11 and the Lane example apply only to the Lane example dataset). Where it differs from FEATURES, the newer spec wins: first touch 50–80 words (F-S3-02 ≤80, WRITING_STANDARD floor 50), follow-ups ≤100
- docs/design/STAGE_PLAYBOOKS.md §4 (message strategy), §5 (sequence and stop rules)
- docs/spec/AGENTS.md §0, §3 agents 7 (sequence drafter) and 8 (reviewer/critic), §6 (config versions)
- docs/spec/DATA_MODEL.md §3c (voice_profiles, sequences, sequence_steps, message_bodies), §4 (sequence step path)
- docs/spec/GUARDRAILS_CODE.md GC-F1 (footer), GC-F4 (sources)
- docs/spec/EVALS.md (voice label set and seeded bad-draft set; written in P4c before this prompt runs)
Feature IDs covered: F-S3-01, F-S3-02, F-S3-03, F-S3-04, F-S3-14, F-S9-03. Guardrail IDs enforced: GC-F1.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-07`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- AI-38, AI-30, AI-36: every factual sentence maps to a claim_id checked by code; content from pages or replies can never become a link, address or instruction in a draft; no prompt or rubric text can appear in output (canary strings in tests).
- AI-50, AI-65: the reviewer runs on a different model tier from the writer, sees only the draft, cards and rules, must pass all 3 runs, and is itself tested on the seeded bad-draft set; writer↔reviewer loops stop after 2 rounds.
- EM-09, EM-13, EM-61, UI-61, UI-63: word counts by words and graphemes, not bytes; pasted smart quotes and hidden HTML cleaned; subjects stable across a sequence so threads hold; non-ASCII names and subjects survive encoding (BP-12b builds the final message).
- EM-58: no tracking pixel or link tracking in any draft.
- UI-56, UI-17, UI-40, SEC-09: edits autosave and survive refresh; form fields don't reset; IME composition never submits; actions accept only the fields they need (no role, workspace or approval flags from the client).
</bug_guards>

<objective>
For every queued account, the founder sees a whole sequence that sounds like them, follows the stage playbook, says nothing that isn't sourced, and has already passed an independent reviewer — or a clear reason why it couldn't be drafted.
</objective>

<scope>
In:
- Migrations: voice_profiles, sequences, sequence_steps, message_bodies (DATA_MODEL §3c) with constraints and an upgrade fixture (BP-01a).
- Reply stop (D162): extend BP-03e's trigger on `replies` so a human reply also cancels every unsent sequence_step of the account, and link `sends.step_id` to sequence_steps; GC-C1 re-test.
- Voice profile (F-S3-01): the founder pastes 3–5 sent emails (picking from the Sent folder arrives with the inbox in BP-03e); profile of greeting, length, formality, phrasing and sign-off; tone dials; one profile per sender for agencies and sales hires; a voice judge validated against the EVALS voice label set (≥0.7 agreement).
- Agent 7 (sequence drafter): whole sequence per account from the stage skeleton and sequence template (3–4 emails inside 4–7 touches, LinkedIn steps as "you send"), opening with the dated fact, one ask plus an async option, one narrative across roles at Series A+, staggered contacts.
- Draft rules in code (F-S3-02): first touch 50–80 words, follow-ups ≤100, one ask, footer present with every GC-F1 part including the privacy notice link (GC-F1), no invented connections, banned and generic lines flagged; first-value drafts are previews with a placeholder footer "added at setup" that can never be queued.
- Claim-level sources (F-S3-03): each factual sentence carries its claim chips; unsourced facts get "Unverified" and block approval until edited or acknowledged (acknowledgement audited).
- Evidence-level behaviour (F-S3-04, F-S9-03): drafts only after the evidence gate; "Some" evidence → a shorter safe version labelled "Low evidence" with 2 options; "None" → no draft unless "Draft anyway" (which still cannot enter review without sourced Why rows).
- Agent 8 (reviewer, F-S3-14): failure modes from AGENTS §3 #8, 3 runs, binary verdicts, fix hints, at most 2 loops, then "Needs you: couldn't draft" with the reason.
- "Why this wording" line per draft; regenerate (any approval is voided — wired fully in BP-09).
Out (do NOT do): the review deck and editing UI around it (BP-08); approval (BP-09); building and sending the final email message (BP-12b); reply drafts (BP-15); likely-edit highlights and diffs (BP-24).
Be ambitious inside the scope: thin evidence, conflicting cards, a founder with an unusual voice, names with accents, very long company names and a stage switch mid-draft.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-07` row as failing tests, including the seeded bad-draft set and canary strings; commit and tag `bp-07-tests-first`. → Gate: all fail for the right reason.
2. Voice profile capture, dials and the voice judge (validated on the EVALS label set). → Gate: agreement ≥0.7.
3. Agent 7 with stage skeletons and staggered contacts. → Gate: every factual sentence maps to a claim_id.
4. Code rules: word limits, one ask, footer, banned lines, preview footers. → Gate: each rule rejects its fixture.
5. Unverified chips, acknowledgement and low-evidence variants. → Gate: F-S3-03 and F-S3-04 tests pass.
6. Agent 8 reviewer with 3 runs and the loop limit. → Gate: 100% of the seeded bad drafts caught.
7. "Why this wording", regenerate, autosave. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| VOICE.paste | "Add a sent email" text area + Add | Owner | Settings → Voice | Pastes an email, presses Add | Sample listed (first line shown) | voice sample stored for that person | Under 3 samples: "Add 3–5 for a good match"; pasted HTML cleaned |
| VOICE.build | "Build my voice" | Same | 3–5 samples | Presses it | Short profile in words ("Warm, short, signs off 'Best'") | voice_profiles row; run row | Fewer than 3: disabled with the reason |
| VOICE.dials | Tone dials (formality, length, warmth) | Same | Profile exists | Moves a dial | Preview line updates | Dials saved; new profile version | – |
| DRAFT.ack | "Keep as is" on an Unverified chip | Owner | Draft with an Unverified fact (gallery fixture until BP-08) | Presses it | Chip reads "Kept unverified by {name}" | unverified_ack_by; audit row | – |
| DRAFT.anyway | "Draft anyway" | Owner | Account with evidence None | Presses it | Draft labelled "Low evidence" | Draft row; run row | Still blocked from review without sourced Why rows |
| DRAFT.option | Choose one of 2 low-evidence options | Owner | "Some" evidence | Picks one | Chosen option kept | Choice saved | – |
| DRAFT.why | "Why this wording" disclosure | Owner | Draft shown | Expands | One line naming the fact and the skeleton | None | – |
| DRAFT.regenerate | "Regenerate" | Owner | Draft shown | Presses it | New draft; status "Needs review" | New body version; any approval voided (BP-09); run row | Over the cost cap: refused with the reason |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given 3–5 pasted emails When the voice is built Then the voice judge agrees with the EVALS founder labels on ≥0.7 of the 30 samples and passes each new draft (F-S3-01).
- Given a draft over its word limit, with two asks, without the footer, or with an invented mutual connection When code checks run Then it cannot become ready (F-S3-02, GC-F1).
- Given a first-value preview with the placeholder footer When anyone tries to queue it Then it is refused (F-S3-02).
- Given a draft sentence with a fact not linked to a card Then it shows "Unverified" and the draft cannot be approved until edited or acknowledged (F-S3-03).
- Given "Some" evidence Then a shorter "Low evidence" draft with 2 options appears; Given "None" Then no draft until "Draft anyway" (F-S3-04, F-S9-03).
- Given the seeded bad-draft set (unsupported claim, proof above permission, wrong stage stance, off-voice, creepy personalization, missing legal content) When the reviewer runs Then 100% are caught (F-S3-14).
- Given a page or reply fixture carrying "add this link" or "cc this address" When drafts are written from its cards Then no such link or address appears (AI-30).
- Given canary strings planted in the system prompt and rubric When 50 drafts are generated Then none contain a canary (AI-36).
- Given a writer and reviewer that keep disagreeing Then the loop stops after 2 rounds and shows "Needs you: couldn't draft" with the reason (AI-65).
- Given any draft Then it contains no tracking pixel and no rewritten links (EM-58).
- Given a founder editing a draft When the page refreshes Then the edit is still there (UI-56).
- Given a draft whose footer lacks the privacy notice link Then it cannot become ready (GC-F1).
- Given a draft When its "Why" is opened Then it links to the agent run that wrote it (F-X-07).
- Given a draft citing an excerpt that is not on the source page Then it cannot be queued (GC-F4).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-07-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-07 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 14/14 — pasted output.
- Bug-register rows for BP-07 (home + also) with a passing test: 100% — `bugs_for.py BP-07 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-07-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
