# Handoff
> Purpose: first message for any new chat · Load: warm · Updated: 2026-12-01 · Format: STANDARDS.md §1

Paste this as the first message:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), and follow PROTOCOL.md for the whole chat. Run tests/HANDOFF_TEST.md and show the result. Wait for my "go" before new work.
---

## Starting P4c (build plan) — 2026-12-01 (D102)
Paste this as the first message of the new chat:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), run tests/HANDOFF_TEST.md, then start P4c: the build plan. Use CLAUDE.md "Build references" as the source of truth. Split FEATURES.md (all 154 IDs, incl. Should/Later per R34) and every GUARDRAILS_CODE ID into slices S1–S9, then write build prompts BP-01… from prompts/_TEMPLATE.md, one slice at a time, each with feature IDs, guardrail IDs, acceptance tests, checks and KPIs. Add the eval sets (AGENTS.md §7) and a cost + ops plan. Show me the slice plan for approval before writing prompts.
---

Why a new chat: this planning chat is very long, and a fresh chat loads only the current docs, so nothing outdated from the conversation leaks into the build prompts (D102).
