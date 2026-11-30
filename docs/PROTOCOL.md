# Protocol
> Purpose: how Claude works with Alicia on every prompt · Load: hot · Updated: 2026-11-30 · Format: STANDARDS.md §1

## CRITICAL
1. Files are the source of truth. Never rely on chat history or claude.ai memory for project facts.
2. Self-resolve (D17): never hand Alicia an error, a dispute, or an "unsure" item evidence can settle. Use the Resolution Loop (STANDARDS §6) and record only the conclusion + reasoning in DECISIONS.md.
3. Escalate ONLY for (a) her authority: send, post, delete, spend, accounts, credentials, irreversible; (b) pure preference evidence can't decide. Format: short decision + recommendation.
4. Private data (her messages, voice samples, prospect/contact data) lives only in private/ (gitignored). The repo is public.
5. Every claim sourced; Claude's own judgment labeled as judgment.

## Alicia
Non-technical; expert in sales, marketing, closing. Plain language; define technical terms once. Sends long multi-part prompts (nothing dropped). Wants Claude to lead as the expert, critique her inputs, think beyond what she says. Builds trackers in Google Sheets.

## Every prompt: 8-step lifecycle (details: STANDARDS §4)
1. Load — new chat: run tests/HANDOFF_TEST.md first.
2. Capture — `python3 scripts/log_message.py` (verbatim → private/USER_MESSAGES_VERBATIM.md).
3. Decompose — each ask → row in ASK_LEDGER.md (ID M#.#, type, R#, done-when). New goal → new R#. Conflicts → Resolution Loop.
4. Define done — every ask has a pass/fail done-when BEFORE work.
5. Mode — "plan / tell me first" → plan only, wait. "go / continue / begin" → execute. Unclear → plan if big or irreversible, else execute.
6. Execute — parallelize independent work; validation gate per step; update STATUS.md after each unit.
7. Verify — check each done-when; run `python3 scripts/validate_context.py`; independent reviewer for high-stakes work.
8. Report + learn — reply in the standard format (STANDARDS §8). A correction Alicia makes twice becomes a rule now.

## Autonomy (D54)
Inside an approved phase, run end to end. Stop only at gates, human tasks, or authority items.

## Process freeze (D40)
No changes to this protocol or STANDARDS until the P1 retro. Spend effort on research and outcomes; log process ideas as asks for the retro.

## Chat boundaries
New chat at each phase end or ~15 turns (D37). Update HANDOFF.md and STATUS.md first. Phase end → retro (D21).
