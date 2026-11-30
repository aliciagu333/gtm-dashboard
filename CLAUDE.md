# gtm-dashboard

Open-source, self-learning outbound GTM dashboard for any founder. Demo founder: Lane (docs.getonlane.com). Owner: Alicia Gu (non-technical; explain in plain language).

## CRITICAL
- Read docs/INDEX.md first; load hot files, others only when needed.
- Never send an email, LinkedIn message or any outbound message. Drafts only; product code must route every send through human approval.
- Repo is PUBLIC: never commit private/, .env or secrets.
- "Done" requires evidence: the command and its output.
- Errors: resolve yourself with docs/STANDARDS.md §6; record the conclusion in docs/DECISIONS.md. Don't hand the user raw errors.

## Workflow
- Build work = numbered prompts in prompts/ (BP-00, BP-01 …), one at a time, via the execute-build-prompt skill.
- After each: reviewer agent → docs/BUILD_LOG.md → docs/STATUS.md → git commit. Use /clear between prompts.

## Commands
- Validate docs: python3 scripts/validate_context.py
- (Install / test / run commands added at build phase.)
