# Handoff
> Purpose: first message for any new chat · Load: warm · Updated: 2026-12-01 · Format: STANDARDS.md §1

Paste this as the first message:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), and follow PROTOCOL.md for the whole chat. Run tests/HANDOFF_TEST.md and show the result. Wait for my "go" before new work.
---

## Starting P4c (build plan) — 2026-12-01 (D102, D103)
Paste this as the first message of the new chat:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), CLAUDE.md "Build references", and run tests/HANDOFF_TEST.md.

Your task in this chat is P4c, the build plan: split FEATURES.md (all 154 IDs, including Should/Later per R34) and every GUARDRAILS_CODE ID into slices S1–S9, then write build prompts BP-01… from prompts/_TEMPLATE.md, one slice at a time, each with feature IDs, guardrail IDs, acceptance tests, checks and KPIs. Add the eval sets (spec/AGENTS.md §7) and a cost + ops plan.

Before doing any of that work, STOP and reply only with an "Understanding brief" so it can be audited. Use exactly these headings, plain language, under 700 words, citing file names and D#/R#/F-/GC- IDs:
1. Handoff test result (validator line, R count, phase/now/next as in STATUS.md).
2. The product in 3 sentences (who it's for, what it does, what makes it different).
3. Fixed rules you must never break (list them).
4. Source-of-truth files you will build from, and which older docs you will ignore when they conflict.
5. What P4c must produce, in order, and the gate for each (what Alicia approves).
6. How you will make sure no feature or guardrail is dropped (R34, ID coverage check).
7. Open choices you expect to settle in P4c (e.g. email-verification vendor, Langfuse masking) and your default for each.
8. Risks or contradictions you noticed in the docs, if any.
9. Questions for Alicia (only true preferences; otherwise "none").

Then wait for my go before starting the slice plan.
---

Why a new chat: this planning chat is very long; a fresh chat loads only the current docs, so nothing outdated from the conversation leaks into the build prompts (D102). Why the brief: Alicia pastes it back into the planning chat, which audits it against the docs and decisions before P4c starts (D103).
