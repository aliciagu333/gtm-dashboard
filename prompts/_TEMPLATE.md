# BP-NN: [title]
Serves: R#, R# | Decisions: D# | Phase: P6 | Depends on: BP-NN (passing)
Recommended effort: medium  (high only if the main work is Tier 1: send gate, outbox, suppression, data safety)
Status: draft (lean build mode, D200: about 800 words)

<objective>
[One sentence: the outcome, not the activity.]
</objective>

<must_work>
The happy path plus the common errors a real founder will hit, as about 5-8 acceptance tests (Given / When / Then). Every Tier 1 test is kept unchanged. Tier 2 tests are written with the code.
- Given [...] When [...] Then [...]
</must_work>

<tier1_rules>
(Tier 1 areas keep every safeguard unchanged (D197): tests-first commit (record its hash in docs/build-log/BP-NN.md), a contract row plus e2e for each Tier 1 control, a test per Tier 1 bug row, and the full reviewer checklist.)
The Tier 1 rules this prompt touches, pasted verbatim (GUARDRAILS_CODE ids, send gate, opt-outs ...). Delete the section if the prompt is all Tier 2.
</tier1_rules>

<spec_excerpts>
Only the exact lines of the specs this prompt needs, pasted inline (data model rows, screen copy, UI_COPY lines). No "read these specs" lists.
</spec_excerpts>

<out_of_scope>
[What this prompt does not do. Rare or extreme cases go to docs/HARDENING_BACKLOG.md, one line each.]
</out_of_scope>

<checks>
`pnpm verify:fast` while building; `pnpm verify:full` once before the PR; `python3 scripts/bugs_for.py BP-NN` for the bug rows (Tier 1 rows need a test, Tier 2 rows are a reviewer checklist). CI runs the 3-browser e2e. Founder-journey e2e extended with this prompt's steps (Tier 2).
</checks>

<when_done>
Reviewer agent against this prompt (Tier 1 areas get the full checklist). Write docs/build-log/BP-NN.md (start and merge times, evidence). Failure: the 3-attempts rule (D140), record a D#.
</when_done>
