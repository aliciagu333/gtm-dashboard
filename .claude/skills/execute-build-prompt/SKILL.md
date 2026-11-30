---
name: execute-build-prompt
description: Executes one numbered gtm-dashboard build prompt (prompts/BP-NN-*.md) end to end with validation gates, acceptance tests, evidence, and status updates. Use when the user says "run BP-03", "execute the next build prompt", "continue the build", or pastes a build prompt from the prompts folder. Do NOT use for planning, research, or editing the docs folder.
metadata:
  author: Alicia Gu
  version: 1.3.0
---
# Execute a build prompt

## CRITICAL
- Run exactly one build prompt per invocation, in numeric order. If its "Depends on" prompt is not marked passing in docs/BUILD_LOG.md, stop and say so.
- CLAUDE.md rules apply (drafts only, evidence for done, self-resolve errors).

## Step 1: Load context
Read docs/INDEX.md, docs/STATUS.md, docs/BUILD_LOG.md (if it exists), then the build prompt file.
Gate: you can state the prompt's Objective, Scope-Out list, and acceptance tests in one short paragraph.

## Step 2: Plan
List the files you will create or change and why. If anything in the prompt conflicts with docs/REQUIREMENTS.md or docs/DECISIONS.md, resolve it with the Resolution Loop (newer explicit requirement wins unless it breaks a safety rule) and record the D#.
Gate: plan covers every step and every acceptance test.

## Step 3: Build
Follow the prompt's steps in order. Pass each step's validation gate before moving on.

## Step 4: Verify
Run every command in "Checks to run". Run each acceptance test. If a check fails: read the error, research it, try a different fix, re-run. After 3 different approaches, switch to a fallback that still meets the requirement, and record it in docs/DECISIONS.md as a D# (type: resolution).
Gate: all acceptance tests pass with evidence.

## Step 5: Record
Run the reviewer agent against the prompt. Append to docs/BUILD_LOG.md: | BP-NN | date | pass/fail per test | evidence | open issues |. Update docs/STATUS.md. git commit.

## Example
User says: "run BP-03"
Actions: load context, confirm BP-02 passing in BUILD_LOG, plan, build, run checks, log.
Result: BP-03 built, tests passing with pasted output, BUILD_LOG and STATUS updated.

## Troubleshooting
- Dependency not passing: stop; tell the user which prompt to run or fix first.
- Prompt is ambiguous: check docs/REQUIREMENTS.md and docs/DECISIONS.md first; resolve from them. Ask only if it is a pure preference.
- Tests flaky: run 3 times; report the pass rate, do not mark passing below 3 of 3.
