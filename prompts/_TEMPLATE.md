# BP-NN: [title]
Serves: R#, R# | Decisions: D# | Phase: P6 | Depends on: BP-NN (passing in docs/BUILD_LOG.md)
Recommended effort: [medium | high]
Status: draft (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
[1–3 rules that must not be broken in this step]
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references", then: [specific files, e.g. docs/design/SCREENS_SPEC.md §n, docs/spec/DATA_MODEL.md §n, docs/spec/GUARDRAILS_CODE.md IDs]
Feature IDs covered: [F-…]. Guardrail IDs enforced: [GC-…].
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-NN`. Every printed row becomes a test in tests/bugs/<ID>.test.* (or pgTAP for database rows), written and committed with the acceptance tests before any feature code (rail BR-1). Rails BR-1…BR-12 (docs/spec/BUG_PREVENTION.md §2) apply. Key rows for this prompt: [IDs that shape the design, if any].
</bug_guards>

<objective>
[One sentence: the outcome, not the activity.]
</objective>

<scope>
In: [...]
Out (do NOT do): [...]
Be ambitious inside the scope: handle empty, error and edge states, not just the happy path.
</scope>

<steps>
1. [step] → Gate: [what must be true before step 2]
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
One row per control the prompt adds, including Back, Cancel, dismiss and links. Each row needs a state driver (fixture for its Given) and one e2e test that acts through act(contractId) and checks the screen AND the database (expectDb or expectNoDataChange). Controls carry a unique data-contract="<Contract ID>".
| Contract ID | Control | Roles that see it (others: hidden or greyed with reason, per PERMISSIONS) | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given [...] When [...] Then [...]
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full  (lint + typecheck → unit → database → e2e on a production build → control inventory → bug tests → mutation on the safety core → full regression of earlier prompts)
- git diff bp-NN-tests-first -- tests/ supabase/tests tooling/rail-fixtures  (expect no changes after the tests-first tag)
- python3 scripts/bugs_for.py BP-NN --check
- [prompt-specific commands]
</checks>

<kpis>
- [metric]: [target] — measured by [how]
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution).
</on_failure>

<when_done>
0. Tests first (rail BR-1): acceptance (each with an @spec: tag), contract and bug tests were committed and tagged bp-NN-tests-first before feature code; name the tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
