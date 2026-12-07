# BP-08: Daily review queue: the deck, verdicts, edits, time budget, stage variants
Serves: R2, R29, R30, R35 | Decisions: D79, D84, D89–D99, D108, D111, D115, D118, D400 | Phase: P6 | Depends on: BP-07 (merged)
Recommended effort: medium
Status: approved, rewritten lean (D382, Alicia 2026-12-07; was reviewed D120, D122)

Lean mode (D197, D382): this prompt is mostly Tier 2 (screens, keys, copy). Tier 1 = "nothing sends from here", the daily-cap sizing, shortcuts that can never act twice, on the wrong card or while typing, multi-tab "Already reviewed", change notices, and an edit that voids approval: keep those tests-first. Everything else: tests with the code, no tests-first commit, no tag, no per-control e2e. Extend the founder-journey e2e with "review the deck". Rare cases: docs/HARDENING_BACKLOG.md (BP-08 section). Do not read DECISIONS.md or BUG_PREVENTION.md whole.

<critical>
- Nothing auto-sends: the queue only collects verdicts; approval is BP-09, sending BP-12a/b.
- Shortcuts act only on the focused card, never while typing, never twice on key repeat; they can be turned off or remapped (WCAG 2.1.4); every shortcut has a visible button.
- The queue never holds more than today's cap allows or the founder's time budget fits.
- One founder per workspace (D118).
</critical>

<context>
Feature IDs covered: F-S1-10, F-S3-06, F-S3-07, F-S3-08, F-S3-09, F-S3-10, F-S3-13a, F-S3-19 (re-tests F-S1-07). Guardrail IDs: none (re-tests GC-A1 by keeping approval out of non-Owner paths).
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-08` (prints only this prompt's rows). Tier 1 rows need a test before the code: UI-04, UI-07, UI-39, UI-41, UI-42, UI-52, CC-11, CC-13, UI-35 and UI-92 (keep the standing BP-02 test). Tier 2 rows are a reviewer checklist, not tests.
</bug_guards>

<objective>
A founder reviews a day's work (accounts, drafts, replies, LinkedIn to send) in one calm list, 30 drafts in under 10 minutes, every decision one key or click away.
</objective>

<scope>
In:
- Migration: `review_actions` (DATA_MODEL §3c) with upgrade fixture. Key remaps and on/off in BP-04b's `user_settings` (add a column only if missing).
- Change notice (D400): the action wrapper publishes one `db:changed` BroadcastChannel notice per committed write (table + ids, no bodies); deck and lists re-read on it; "Already reviewed" listens to the same channel.
- Today page in SCREENS_SPEC §1 order: header, Blockers, Since-you-left, Needs you (4 cells), Agent asks (≤5/day, safe default never "send"), Review deck, status strip. Deals (BP-18) and Last week (BP-19) stay empty slots.
- Deck: one mixed list sorted by recommendation; account card with Decision panel, Why rows, All 10 criteria, Show sequence (full bodies, To line, edit in place); last touch / reply / edit strip; stage variants (pre-seed "Required 3 of 3" + "What argues against"; seed per-contact rows and proof chips; Series A+ tier chip and contact stack; regulated "Compliance not verified").
- Verdicts: A approve (wired in BP-09), E edit, S skip (reason: wrong fit, bad timing, already talking, other), L later, J/K move; remappable and switchable off in Settings; "12 of 20 reviewed"; end state. Focus moves to the next card.
- Inline edit with autosave; Regenerate returns the item to "Needs review".
- Queue sizing: draft 20 s, reply 60 s, brief 120 s against the founder's minutes, capped by `sendCapLeftToday()` (ramp start 10 per mailbox minus today's sends until BP-12a points it at send_counters; tests inject it).
- Edit-rate log and the nudge when accept-as-is rises while edits fall over 2+ weeks. The "AI can be wrong on facts" note in the queue.
Out: approval, bulk approve, Undo (BP-09); sending; reply cards (BP-15); LinkedIn list (BP-14); time estimate (BP-24).
</scope>

<steps>
1. Tier 1 tests first, commit, record the hash in docs/build-log/BP-08.md. Then: migration + change notice → Today → deck and variants → verdicts and keys → edit/regenerate → sizing → nudge.
2. `pnpm verify:fast` while building; `pnpm verify:full` once before the PR; CI's 3-browser e2e is the e2e run.
</steps>

## Interaction contract
Tier 1 (registry row + e2e): DECK.edit (voids any approval), TODAY.ask.answer (expired → safe default, never send). Tier 2, mark `"tier": 2`: TODAY.needs.cell, DECK.skip, DECK.later, DECK.next/prev, DECK.sequence, DECK.regenerate (refused over the cost cap), QUEUE.nudge.ok; SETTINGS.keys is already Tier 2 (conflict: "Already used for …").

<acceptance_tests>
Tier 1 (tests first, unchanged):
- No action in the queue sends anything.
- Each verdict key runs the matching visible button's action with the deck focused; typing "a" in the editor fires no verdict; with shortcuts off, keys do nothing (UI-39); a held key acts on exactly one card (UI-41); the handler acts on the focused card, not a stale index (UI-42).
- Cap of 10 sends left and a 10-minute budget: the queue never holds more than fits both.
- 3 cards, card 1 gets a verdict: deck shows 2 with no reload, in this tab and a second tab (UI-04); the same card open in two tabs shows "Already reviewed" in the second and acts on nothing (UI-52); Back/Forward keep deck position (UI-07).
- Editing a draft voids any approval; a Skip without a reason is refused; an expired agent ask applies its safe default and never sends.

Tier 2 (with the code):
- Mixed queue sorted by recommendation with the touch/reply/edit strip.
- 12 verdicts of 20 → "12 of 20 reviewed"; regenerated draft returns to "Needs review".
- Pre-seed, seed and Series A+ fixtures render their variants; regulated shows "Compliance not verified".
- Accept-as-is rising and edits falling over 2+ weeks fires the nudge; the "AI can be wrong on facts" note is visible.
- 30 drafts reviewed by script need ≤2 actions each and each card renders <200 ms.
</acceptance_tests>

Tests-ahead branch tests-ahead/bp-08 (6e32205, stacked on bp-07): Tier 1 = bp-08-queue cap sizing, the UI-04, UI-07, UI-39, UI-41, UI-42, UI-52 bug tests, CC-11, CC-13, UI-35. Tier 2 hardening, drop if unfinished: bp-08-deck stage-variant cases, bp-08-keys remap/conflict cases, UI-34, per-control e2e.

<checks>
Paste command and output: `pnpm verify:fast`; `pnpm verify:full` once on the final tree; `python3 scripts/bugs_for.py BP-08`; `python3 scripts/validate_context.py`.
</checks>

Design: tokens.css only, UI_COPY checklist, axe 0 violations, keyboard, 320 px.

<on_failure>
Resolution Loop (docs/STANDARDS.md §6): up to 3 approaches, then a fallback that meets the requirement; record a D# from your block. Fix wrong tests yourself (D140); never weaken a Tier 1 rule. Stop for Alicia only for money, an account or her own sign-in.
</on_failure>

<when_done>
Reviewer agent → docs/build-log/BP-08.md (tests-first hash, D#s, build time start to merge) → docs/build_queue.json → BUILD_LESSONS line if useful → PR.
</when_done>
