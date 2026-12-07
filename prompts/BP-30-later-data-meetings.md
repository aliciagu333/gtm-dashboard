# BP-30: Later features 1: bring-your-own data APIs, consented call recording, rehearsal mode
Serves: R4, R32, R36 | Decisions: D101, D110, D112, D115, D118 | Depends on: BP-29 (merged) | Recommended effort: high (key store, quarantine, consent and data deletion are Tier 1)
Status: approved, lean rewrite (D200)

<objective>
Founders who want more data, a record of their calls, or practice before a big meeting get it, with consent, cost and source rules intact.
</objective>

## Tier 1 rules this touches (verbatim)
- Paid enrichment runs only with the founder's own key, never re-runs automatically, and never uses a vendor whose data is LinkedIn-derived (GC-G1).
- Call recordings exist only with per-session consent, off by default; the app never joins calls as a bot. Nothing is transcribed by a paid service (R37, D631).
- Uploaded transcripts go only through BP-03c's quarantined extractor (GC-G2). Keys stay in the local key store, never backed up (SEC-52).
- Raw transcript text lives in a private file, not in the database or any backup, and is deleted with the meeting, by `erase_person()`, by the 12-month purge and by workspace deletion.
- One founder per workspace (D118).

## Must work
1. Enrichment adapter (D630): founder's own key; estimate and cost cap before each run; results stored as sourced evidence `vendor:<id>`; never auto re-run (unique key plus a lint that the adapter is importable only from the ENRICH.run action). No vendor is cleared, so production lists none: the screen shows BP-25's CSV import and "No data vendors are connected yet". Build and test with a fixture vendor in tests/support only. A vendor is added later only by a D# with its written no-LinkedIn statement, its card-free tier and its host added to CONNECT_SRC with the SEC-50 test updated. Transcript extraction keeps only the prospect's and the founder's own statements. Keep Admin/Member/Viewer rules in the permissions map for BP-32. Drop any field or URL pointing at linkedin.com. A wrong key reserves no cost and is not retried.
2. Call recording (D631): off by default in Settings; migrations `call_consents`, `meeting_recordings` with constraints and upgrade fixture. After ticking per-session consent (script from BP-27) the founder uploads (a) a transcript (.txt .vtt .srt .md; 2 MB, 200,000 chars) through the quarantined extractor to BP-17's outcome prefill only, under BP-03d's estimate and cap, or (b) a recording kept as a private on-device attachment (500 MB cap, refused when storage is not OK), never uploaded, transcribed or backed up. Say plainly audio is not turned into text because that needs a paid service.
3. Rehearsal mode (D632): migrations `rehearsal_sessions`, `rehearsal_turns` (erased with the person). Text practice with an AI buyer built from the kit, BP-27's confirmed objection log and the stage; each turn and the feedback run under BP-03d's reservation; max 20 founder turns; thin history says "built from the kit only; no past calls yet"; every feedback point cites a kit item id and code drops uncited points. A rehearsal never sends, drafts or changes an account.


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- ENRICH.key (vendor not cleared: not listed), ENRICH.run (over the cap: refused), REC.setting, REC.consent (unticked: upload disabled), REC.upload. REHEARSE.start is Tier 2.

<acceptance_tests>
- Given the production vendor list Then it is empty; Given the fixture vendor Then enrichment needs the founder's key and an estimate, never re-runs automatically, drops LinkedIn-pointing fields, and a wrong key reserves no cost (F-S2-12, GC-G1). [Tier 1]
- Given a transcript or recording uploaded Then raw text is in no database table and no backup, audio is never transcribed or uploaded, and the meeting, `erase_person()`, the purge and workspace deletion each remove it (D631). [Tier 1]
- Given recording off by default, or consent not confirmed Then no recording or transcript can be uploaded (F-S6-10). [Tier 1]
- Given a transcript with a planted instruction Then it goes through the quarantine and changes nothing (GC-G2). [Tier 1]
- Given a rehearsal Then the buyer raises objections from the kit, uncited feedback is dropped, and the session stops at 20 turns (F-S6-13).
</acceptance_tests>

## Out of scope
Meeting bots, automatic recording, any LinkedIn-derived vendor. Rare cases (2-hour transcript over the cap, audio when storage is full, extra attendees) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-30` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-30`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D630-D639). Log to docs/build-log/BP-30.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
