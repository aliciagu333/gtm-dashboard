# BP-00: Project setup, safety rails, public repo
Serves: R9, R12, R16, R25 | Decisions: D7, D19, D27, D34 | Phase: P6 (may run during P1) | Depends on: none
Recommended effort: medium

<critical>
- Never commit anything in private/, .env, or any secret. The repo is PUBLIC.
- Do not edit docs/ except appending to BUILD_LOG.md and updating STATUS.md.
</critical>

<context>
Read docs/INDEX.md, CLAUDE.md, .gitignore, .claude/settings.json.
</context>

<objective>
The project is version-controlled and published to github.com/aliciagu333/gtm-dashboard with private data provably excluded, so every later step can be checkpointed and rolled back.
</objective>

<scope>
In: git init, confirm .gitignore, BUILD_LOG.md, secret scan, first commit, create the public GitHub repo and push.
Out (do NOT do): app code, package installs, touching any other repo (e.g. PaperVoice).
Be ambitious inside the scope: handle empty, error and edge states, not just the happy path.
</scope>

<steps>
1. `git init` if .git does not exist. → Gate: `git status` works.
2. Confirm .gitignore covers .env, .env.*, secrets/, private/. → Gate: `git check-ignore private/USER_MESSAGES_VERBATIM.md .env` prints both.
3. Create docs/BUILD_LOG.md: `# Build log` + `> Purpose: … · Load: warm · Updated: YYYY-MM-DD · Format: | BP | date | tests | evidence | open issues |`. → Gate: validator PASS.
4. Secret scan of tracked files: `git ls-files | xargs grep -nEi "(api[_-]?key|secret|token|password)\s*[:=]" || true` and confirm no private/ paths in `git ls-files`. → Gate: no real secrets, no private files.
5. Commit "BP-00 project setup". → Gate: `git log --oneline` shows it.
6. Ask Alicia to approve the push, then `gh repo create aliciagu333/gtm-dashboard --public --source=. --push` (if gh is not logged in, ask Alicia to run `gh auth login`). → Gate: the repo URL opens and shows no private/ folder.
</steps>

## Acceptance tests
<acceptance_tests>
- Given private/ exists When `git ls-files` runs Then no path starts with private/.
- Given the repo When the validator runs Then it prints PASS.
- Given the GitHub repo page When opened Then CLAUDE.md and docs/ are visible and private/ is absent.
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence:
- git status
- git check-ignore private/USER_MESSAGES_VERBATIM.md .env
- git ls-files | grep -c "^private/" (expect 0)
- python3 scripts/validate_context.py
- git log --oneline
- gh repo view aliciagu333/gtm-dashboard --json url,visibility
</checks>

<kpis>
- Acceptance tests passed: 3/3 — pasted output.
- Private or secret files published: 0 — git ls-files + scan.
</kpis>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution).
</on_failure>

<when_done>
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit and push.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
