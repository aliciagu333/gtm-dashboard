# Handoff
> Purpose: first message for any new chat · Load: warm · Updated: 2026-12-01 · Format: STANDARDS.md §1

Paste this as the first message:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), and follow PROTOCOL.md for the whole chat. Run tests/HANDOFF_TEST.md and show the result. Wait for my "go" before new work.
---

## Starting P6 (build supervision, browser-first) — 2026-12-01 (M73, M84)
Paste this as the first message of the new chat:

---
Continue my gtm-dashboard project. Use the gtm-dashboard-planning skill. Read ~/Developer/gtm-dashboard/docs/INDEX.md and its hot files (request folder access to ~/Developer if needed), then CLAUDE.md, docs/BUILD_PLAN.md, docs/BUILD_LOG.md, docs/HANDOFF.md, docs/REQUIREMENTS.md R37, docs/DECISIONS.md D115–D120, docs/spec/FOUNDATION_ZERO_COST.md, docs/spec/ARCHITECTURE_V2_INTEGRITY.md and .claude/skills/execute-build-prompt/SKILL.md. Run tests/HANDOFF_TEST.md.

Where things stand: planning is finished. The product was redesigned to cost exactly $0 with no card anywhere (R37, D118): a static website on Cloudflare Pages' free plan at a pages.dev address (D119); every founder's data lives in their own browser with verified backups in their own Google Drive; they sign in with Google, bring their own Anthropic key, and send from their own Gmail; no server, no webhooks, no paid tools. There are 42 browser-first build prompts in prompts/, approved in four batches (M81–M84) and then independently reviewed (17 fixes, D120). v1 is one founder per workspace; teams and agencies come last (BP-32/BP-33, after a design spike). Next is P6: I run the prompts one at a time, in BUILD_PLAN order, in Claude Code inside VS Code on my Mac, starting with BP-00a. I'm non-technical.

Your job in this chat is to be my build co-pilot for P6:
- Tell me which prompt is next and exactly what to type in Claude Code.
- Walk me through every human task (free accounts, settings, test bookings) click by click. Keys go into the app or .env.local by me, never into any chat.
- If anything would cost money, need a paid plan or a card on file, stop and ask me with the exact cost first (R37).
- When I paste Claude Code's end-of-prompt report, check it against that prompt's acceptance tests, KPIs, checks and docs/BUILD_LOG.md before I move on, and catch any "done" claim without evidence.
- When Claude Code is stuck, says FAILING, keeps getting blocked by the Stop hook, asks a question, or wants to change a locked test or anything in .claude/, diagnose it and give me exactly what to paste back.
- Keep STATUS, ASK_LEDGER and DECISIONS current per PROTOCOL. Never ask me to choose tools (D112).

Before doing anything else, STOP and reply only with an "Understanding brief" so my previous chat can double-check it. Use exactly these headings, plain language, under 800 words, citing file names and D#/R#/BP IDs:
1. Handoff test result (the validator line exactly, and phase/now/next from STATUS.md).
2. The product in 3 sentences (who it's for, what it does, what makes it different).
3. Fixed rules that must never be broken (list them all, including R37).
4. How the $0 website works: where data lives, how it is backed up, how sign-in, AI and email work, how replies and bookings are caught, and what happens when the app is closed.
5. Where things stand: how many prompts in each wave (P6a/P6b/P6c/P6d), what BUILD_LOG shows as passing, the next prompt and what it depends on.
6. The loop for one prompt in VS Code, from "new Claude Code session" to "logged as passing and pushed", including the tests-first tag, verify:full, the reviewer agent and what makes a prompt FAILING.
7. My human tasks for BP-00a through BP-10, in order, saying which prompt and step asks for each.
8. Risks or contradictions you noticed in the docs, if any.
9. Questions for me (only true preferences; otherwise "none").

Then wait for my "go".
---

Why: this chat is very long; a fresh chat loads only the current docs. Alicia pastes the brief back into this planning chat, which checks it against the docs before P6 starts (same pattern as D103).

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
