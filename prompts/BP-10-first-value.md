# BP-10: First value end to end + the 20-company benchmark
Serves: R1, R2, R4, R29, R36 | Decisions: D99, D105, D107, D110, D112, D115, D118, D430 | Phase: P6 | Depends on: BP-09b (merged)
Recommended effort: medium (almost all Tier 2; the one Tier 1 piece is "a first-value draft can never be queued")
Status: lean rewrite (Alicia's lean build mode, 2026-12-07, D439). Rare cases moved to docs/HARDENING_BACKLOG.md. Follow docs/TESTING_TIERS.md (D197).

## Objective
<objective>
A new founder pastes their website and, in under 5 minutes, sees 3 ranked accounts that fit their stage, each with at least 2 sourced reasons and a preview draft in their own voice. First value sends nothing.
</objective>

## Tier 1 rules this touches (unchanged)
- First-value drafts are previews with a placeholder footer ("added at setup") and can never be queued or approved until the real footer exists (F-S3-02). No send path is added.
- Every reason shown links to a source that resolves and contains its quote (GC-F4). Untrusted page text goes only through the quarantined extractor.
- v1 has one founder per workspace (D118): every control is the Owner's.

## Build
- A fast path through the existing agents right after setup step 2: a small, budgeted research run (first bulk cap and cost reservation apply) that returns the first 3 accounts as they finish, streaming into Today with progress in words.
- Each account: rank, at least 2 sourced reasons, preview draft with the placeholder footer.
- Controls (all Tier 2): FV.open (account card with reasons, sources, preview; fewer than 3 found says how many and what was tried), FV.source (source link opens in a new tab), FV.continue ("Continue setup" goes to the next step). Add `FV` to `tier2Patterns` in tests/contracts/registry.json with this prompt's D# (D439) so these need no per-control e2e.
- `tests/first_value/`: 20 public companies of different stages and industries (no private data), recorded fixtures for CI, and a live benchmark script that prints its hard budget first and refuses to start without the founder's own key (R37). Cloud threads have no key: the builder's gate is the fixture run on the fake clock; the live run is Alicia's, tracked on a needs-alicia issue the builder opens; BUILD_LOG says "passing; live p90 pending" until she has run it (D430).
- Founder-day smoke (BR-12) on the fakes: sign in → backup verified → setup → first value → review → approve → send to a test recipient (stops at approval until BP-12b) → reload and confirm everything is still there. Add it to the founder-journey e2e and `verify:full` (Chromium and WebKit), and extend the journey with the first-value step.

## Must work
<acceptance_tests>
1. Fixture benchmark, 20 companies: p90 time to 3 ranked accounts with drafts is under 5 minutes, and each company produces 3 accounts or a plain reason (F-S1-06, D430).
2. Every reason's source URL resolves and the quote is on the page (F-S1-06, GC-F4). [Tier 1]
3. Anyone trying to queue or approve a first-value draft is refused until the real footer exists (F-S3-02 re-test). [Tier 1]
4. A site that blocks robots or is a one-page site: first value says what it could and could not read and still shows what it found, or says plainly why it found nothing.
5. The first account appears before the rest finish, with progress in words.
6. The founder-day smoke passes end to end on the production build and runs in every later `verify:full`.
</acceptance_tests>

## Out of scope
Any real send; new agents; demo polish. Tests-ahead branch `tests-ahead/bp-10` exists: keep tests 1-6 above; its extra Tier 2 hardening (stage-switch re-rank, slow sites, services company) moves to docs/HARDENING_BACKLOG.md and is dropped unless already passing.

## Checks
<checks>
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR (paste command and output); CI runs the 3-browser e2e, so do not repeat it locally. Log in docs/build-log/BP-10.md (record the tests-first commit hash only if you wrote Tier 1 tests first; no tag).
</checks>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-10`: Tier 1 rows need a test, Tier 2 rows are a reviewer checklist (D197). Do not read BUG_PREVENTION.md whole.
</bug_guards>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 different approaches, then a fallback that still meets the requirement) and record the conclusion as a D#. If a test or rail is wrong, fix it with evidence and a D# (D140); never weaken a safety rule.
</on_failure>
