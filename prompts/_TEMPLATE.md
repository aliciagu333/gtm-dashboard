# BP-NN: [title]
Serves: R#, R# | Decisions: D# | Phase: P6 | Depends on: BP-NN (passing in docs/BUILD_LOG.md)
Recommended effort: [medium | high]

<critical>
[1–3 rules that must not be broken in this step]
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references", then: [specific files, e.g. docs/design/SCREENS_SPEC.md §n, docs/spec/DATA_MODEL.md §n, docs/spec/GUARDRAILS_CODE.md IDs]
Feature IDs covered: [F-…]. Guardrail IDs enforced: [GC-…].
</context>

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

## Acceptance tests
<acceptance_tests>
- Given [...] When [...] Then [...]
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence:
- [command]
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
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
