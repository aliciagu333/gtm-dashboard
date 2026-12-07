# BP-30: Later features 1: bring-your-own data APIs, consented call recording, rehearsal mode
Serves: R4, R32, R36 | Decisions: D101, D110, D112, D115, D118 | Phase: P6 (P6b/P6c, R36) | Depends on: BP-29 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M81–M84; reviewed D120; status line D122) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- Paid enrichment runs only with the founder's own key, never re-runs automatically, and never uses a vendor whose data is LinkedIn-derived (GC-G1).
- Call recordings exist only with per-session consent, off by default; the app never joins calls as a bot. Nothing is transcribed by a paid service (R37, D631).
- v1 has one founder per workspace (D118): every control here is the Owner's; Admin, Member and Viewer controls and tests return in BP-32 (shared workspaces). Keep their rules in the permissions map so BP-32 only switches them on.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then docs/spec/FOUNDATION_ZERO_COST.md and docs/spec/ARCHITECTURE_V2_INTEGRITY.md (the architecture; each spec's §0 "Browser-first amendments" overrides the rest), then:
- docs/design/FEATURES.md rows F-S2-12, F-S6-10, F-S6-13 ("test set at promotion": the tests below are that set, R36)
- docs/spec/GUARDRAILS_CODE.md GC-G1; research/AG-11-pipeline-closing/FINDINGS.md (recording-consent law); docs/spec/AGENTS.md §0 (quarantine for any uploaded transcript)
- the enrichment vendors cleared under GC-G1: none cleared so far (docs/spec/TOOL_CHOICES.md row 8, superseded note; any vendor must have a free tier that needs no card, R37); build the adapter with founder CRM import only, and add a vendor only after a new D# clears it
Pre-flight D630–D632 (this prompt's plan fixes). Feature IDs covered: F-S2-12, F-S6-10, F-S6-13. Guardrail IDs enforced: none (re-tests GC-G1, GC-G3).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-30`. Every printed row (re-test and standing rows) becomes or stays a passing test, committed and tagged before the code. Every new control, table, job and endpoint follows the rails in docs/spec/BUG_PREVENTION.md §2 (contract test, constraints and an upgrade fixture (§2b browser amendments), action wrapper, safe rendering and CSV, idempotent handlers).
</bug_guards>

<objective>
Founders who want more data, a record of their calls or practice before a big meeting get it — with consent, cost and source rules intact.
</objective>

<scope>
In:
- Bring-your-own data APIs (F-S2-12, D630): an enrichment adapter for cleared vendors with the founder's own key; estimate and cost cap before each run; results stored as sourced evidence with provenance `vendor:<id>`; never re-run automatically (unique key plus a lint that the adapter is importable only from the ENRICH.run action). No vendor is cleared, so production lists none: the screen shows BP-25's CSV import and "No data vendors are connected yet"; the logic is built and tested with a fixture vendor that lives only in tests/support and is injected by the test and control-inventory runs. A vendor is added later only by a D# with its written no-LinkedIn statement, its card-free tier and its host added to CONNECT_SRC with the SEC-50 test updated (D591 way). Fields or URLs pointing at linkedin.com are dropped from any vendor result.
- Call recording (F-S6-10, D631): off by default in Settings; migrations `call_consents` and `meeting_recordings` with constraints and an upgrade fixture (BP-01a). After confirming per-session consent (script from BP-27) the founder uploads (a) a transcript file from their meeting tool (.txt, .vtt, .srt, .md; 2 MB, 200,000 characters) that goes through BP-03c's quarantined extractor to BP-17's outcome prefill fields only, under BP-03d's estimate and cap, keeping only the prospect's and the founder's own statements, or (b) a recording file kept as a private on-device attachment (500 MB cap, refused when storage health is not OK), never uploaded, transcribed or backed up; the screen says plainly that audio is not turned into text because that needs a paid service. Raw transcript text lives in a private file, not in the database or any backup, and is deleted with the meeting, by `erase_person()`, by the 12-month purge and by workspace deletion.
- Rehearsal mode (F-S6-13, D632): migrations `rehearsal_sessions` and `rehearsal_turns` (erased with the account's person); a text practice session with an AI buyer built only from the kit's items, BP-27's confirmed objection log and the stage; each buyer turn and the final feedback is a run under BP-03d's reservation, at most 20 founder turns; on thin history it says "built from the kit only; no past calls yet"; every feedback point carries a kit item id and code drops points whose id is not in the kit ("No feedback to give yet" instead of uncited advice); a rehearsal can never send, draft or change an account.
Out (do NOT do): meeting bots, automatic recording, any LinkedIn-derived vendor.
Be ambitious inside the scope: a vendor key that's wrong (no cost reserved, no retry), a vendor result containing a LinkedIn URL, a recording without consent confirmed, a transcript with a planted instruction and extra attendees, a 2-hour transcript over the cost cap, an audio file when storage is full, and a rehearsal on an account with thin history or at the 20-turn cap.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-30` row; commit and tag `bp-30-tests-first`. → Gate: all fail for the right reason.
2. Enrichment adapter with cleared vendors, estimates and no auto re-run. → Gate: GC-G1 and GC-G3 re-tests pass.
3. Consented recording upload and quarantined transcript. → Gate: no consent, no upload.
4. Rehearsal mode. → Gate: feedback cites the kit.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| ENRICH.key | Vendor key field + Save | Owner | Settings → Data sources | Saves a key | "Connected" or the error | Key in the local key store (never backed up, SEC-52); audit row | Vendor not cleared: not listed |
| ENRICH.run | "Enrich" with estimate → Start | Owner | Account or list | Confirms | Results as sourced evidence | Run; cost reserved; audit row | Over the cap: refused |
| REC.setting | "Call recording" on / off | Owner | Settings → Meetings | Turns it on | Saved; consent tick appears on held meetings | user_settings; audit row | Off by default; off hides upload |
| REC.consent | "Everyone on this call agreed to recording" | Owner | Meeting held, recording on in Settings | Ticks it | Upload enabled | Consent record | Unticked: upload disabled |
| REC.upload | "Upload recording or transcript" | Same | Consent ticked | Uploads | Prefill updates | Private file; run row | Too large: streamed or refused with reason |
| REHEARSE.start | "Practise this meeting" | Owner | Kit open | Starts | Practice chat | Session row | – |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the production vendor list Then it is empty and no vendor can be connected; Given the fixture vendor in a test Then enrichment needs the founder's key and an estimate, never re-runs automatically, drops any LinkedIn-pointing field, and a wrong key reserves no cost and is not retried (F-S2-12, GC-G1, D630).
- Given a transcript or recording uploaded Then raw text is in no database table and no backup, audio is never transcribed or uploaded, and the meeting, `erase_person()`, the purge and workspace deletion each remove it (F-S6-10, D631).
- Given recording off by default, or consent not confirmed Then no recording or transcript can be uploaded (F-S6-10).
- Given an uploaded transcript with a planted instruction Then it goes through the quarantine and changes nothing (F-S6-10, GC-G2).
- Given a rehearsal Then the AI buyer raises objections from the kit, feedback points each cite a kit item (uncited points are dropped), and the session stops at 20 turns (F-S6-13, D632).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-30-tests-first -- tests/ tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-30 --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 5/5 — pasted output.
- Bug-register rows for BP-30 (home + also) with a passing test: 100% — `bugs_for.py BP-30 --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-30-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
