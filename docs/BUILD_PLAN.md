# Build plan (P4c)
> Purpose: every feature ID (FEATURES.md v3.0) and guardrail ID (spec/GUARDRAILS_CODE.md) mapped to a slice and one build prompt, in run order · Load: warm · Updated: 2026-12-01 · Format: P4c step 1 (M62); coverage checked by scripts/validate_context.py (R34)

## How to read this
- **Wave (R36, D110).** The whole product is built before the investor demo. P6a = core (all Must features); P6b = complete (every Should feature and the Should part of split rows); P6c = the Later rows. All three are built in P6, in prompt order; the beta (P7) follows with real founders.
- **Order.** The prompt map lists the run order (letter suffixes run in map order; BP-03d runs between BP-03a and BP-03b). Each prompt depends on the one before unless "Depends on" says otherwise. Slice labels follow ROADMAP S1–S9. When a prompt may start and when it may merge is decided by the contract-first DAG (D184): `starts_after` and `merges_after` in docs/build_queue.json, explained in docs/DEPENDENCY_AUDIT.md; the "Depends on" column stays the declared serial order.
- **Split rows.** Written `F-ID (Must)` in P6 and `F-ID (Should: part)` in P7. Both parts must be mapped.
- **Guardrails.** Each GC- ID has one home prompt, where its test from GUARDRAILS_CODE is written and must pass. Later prompts re-run that test (regression), never weaken it.
- **Moved (why, D105, D108).** Agent platform (BP-03a/d/b/c) runs before onboarding (BP-04a): setup reads the founder's site, which must go through the quarantine. F-S9-02 cost cap → BP-03d, because GC-G3 must hold before any research run. F-S1-10 time budget → BP-08, because its test sizes the queue (BP-04b only stores the minutes). F-S5-12 reply capture → BP-03e (Gmail core), because GC-J1 blocks every send without it (re-cut D118; was BP-11). F-S1-06 first value → BP-10, because it needs research and drafting.
- **Corrections applied (D104).** Fresh trigger = source ≤30 days old (90 for regulation) for tier A and bulk approve (GC-J3); the stage window only decides whether a criterion counts toward "Meets N of 10". After a stage switch, approved sequences keep running with their approved text, and each active account gets one "Keep or redraft for {stage}?" question (AGENTS §6).

- **Partial pieces built elsewhere (re-tested, not re-mapped).** F-S1-02 (who approves, invites, join) and F-S3-11 (propose for approval) are homed in BP-32: v1 has one founder per workspace (D118). F-S1-07 queue note → BP-08. F-S1-05 "Keep or redraft" question → BP-09. F-S1-11 workspace switcher behaviour → BP-32 (F-S8-02). GC-G4 12-month purge → BP-29 (F-S9-08). GC-A7 is shown as a blocker in BP-04b and enforced in BP-12a.
- **Browser-first re-cut (D118, M79).** Backbone BP-00a…BP-03e first (milestone A), thin slice through BP-12b (milestone B). Shared workspaces (BP-32/BP-33, wave P6d) come after core because several people sharing one workspace needs browser-to-browser sync. Details: docs/BUILD_PLAN_V2_DRAFT.md (now approved as the map) and docs/spec/ARCHITECTURE_V2_INTEGRITY.md.

## Beta-ready (D185)
The beta with real founders starts as soon as the core is built; the remaining prompts keep building after it, and nothing is dropped. **Beta-ready** means all five hold:
1. Every P6a (core, all Must features) prompt is passing in docs/BUILD_LOG.md and merged: BP-00a, BP-01a, BP-01b, BP-02, BP-03a, BP-03d, BP-03b, BP-03c, BP-03e, BP-04a, BP-04b, BP-05a, BP-05b, BP-06, BP-07, BP-08, BP-09, BP-09b, BP-10, BP-11, BP-12a, BP-12b, BP-13, BP-13b, BP-14, BP-15, BP-16, BP-17, BP-18, BP-19, BP-20, BP-23 (32 prompts; BP-00 is setup and already done).
2. The staging site is deployed by CI from `main` (BP-09b).
3. The founder-day rung (BR-12, switched on by BP-10) is green in `pnpm verify:full` on `main`.
4. The QA lane's 3-browser founder journey on `main` (sign in with fakes → onboarding → research → drafts → approval; Chromium, Firefox, WebKit) is green, with no open `bug` issue against it.
5. The beta founder kit is ready (Alicia's Claude doc "GTM Dashboard — Beta founder kit").

The launch itself (order of work, quality gates, bug bar, Alicia's checklist) is in docs/BETA_LAUNCH_PLAN.md (D259).

**Priority.** P6a prompts get the builders, tests-ahead and pre-flight first. P6b (BP-24 to BP-29), P6c (BP-30, BP-31) and P6d (BP-32, BP-33) only fill slots that no startable P6a prompt can use, and continue after beta-ready. When beta-ready is reached, the coordinator opens a `needs-alicia` issue with one plain sentence: the staging address and what she does next to invite founders. `docs/build_queue.json` marks each prompt's `wave` and `beta_ready`.

## Prompt rules (D105)
1. **One source of truth.** A prompt points to doc sections (file + §) and IDs; it never copies spec text, so a doc fix reaches every prompt. Fixed rules come from CLAUDE.md, which Claude Code loads every session.
2. **One home per ID.** Each F- and GC- ID is built and tested in its home prompt; later prompts re-run its tests and never weaken them.
3. **Tests come from the docs.** Acceptance tests start from the FEATURES "Test" column and the GUARDRAILS_CODE "Test" column, then add empty, error and edge states.
4. **Status line.** Each prompt carries `Status: draft → approved (D#) → run (BUILD_LOG)`. A prompt that has run is never edited; a fix is a new prompt or a D#-logged amendment before it runs.
5. **One prompt per Claude Code session**, in number order, with `/clear` between and the stated effort.
6. **Human tasks are their own steps** with a click-by-click guide (accounts, keys, approvals). Keys go into `.env.local`, never into chat or git.
7. **Bugs and controls (D107, D108).** Every prompt has `<bug_guards>` (run `python3 scripts/bugs_for.py BP-NN`; each row becomes a test before the code) and, if it builds UI, `<interaction_contract>` (one row per control, rail BR-2). Rails BR-1…BR-12 in docs/spec/BUG_PREVENTION.md §2 apply to every prompt.
8. **Size.** A prompt fits one session: about 8 steps and about 60 bug rows at most. A prompt is never half-passed: if a builder finds it too big, it stops, logs the prompt as failing with the reason, and the planning chat splits it (D108).

## Cross-cutting features: home prompt + standing check
Each F-X row is built in its home prompt. After that it is a standing check in every later UI or agent prompt (template `<design_checks>`; reviewer agent).
| F-X | Home | Standing check in later prompts |
|---|---|---|
| F-X-01 WCAG 2.2 AA, axe in CI | BP-02 | axe 0 violations, keyboard path |
| F-X-02 "View as table" on charts | BP-02 | every new chart |
| F-X-03 Plain three-layer copy | BP-02 | UI_COPY checklist |
| F-X-04 Undo + activity log | BP-02 | every reversible action |
| F-X-05 Empty states | BP-02 | every new list |
| F-X-11 320 px reflow | BP-02 | queue, kit, approvals |
| F-X-12 ⓘ definitions | BP-02 | no ⓘ repeats its label |
| F-X-13 Decision / Evidence labels + disclosures | BP-02 | every judged item |
| F-X-07 Agent runs traced (local run log, masked) | BP-03a | every new agent |
| F-X-09 Untrusted-content quarantine | BP-03c | red-team fixtures per agent |
| F-X-10 Eval + red-team suite in CI | BP-20 | blocks merge on regression |

## Prompt map
| BP | Slice | Wave | Title | Depends on | Features | Guardrails |
|---|---|---|---|---|---|---|
| BP-00a | All | P6a | Build rails for a browser app: tests-first lock, verification ladder, Playwright on Chromium/WebKit/Firefox, control inventory, fake Gmail/Drive/Anthropic, CSP + static-export checks, supply chain | BP-00 | – | – |
| BP-01a | S9 | P6a | Browser database: PGlite in a worker, multi-tab leader, migrations + upgrade fixtures, core tables, audit log, persistent-storage request, storage health | BP-00a | – | GC-G4, GC-I1 |
| BP-01b | S1 | P6a | Google sign-in, Drive backup/restore/verify, sending lock, action wrapper, "Where your data lives" | BP-01a | F-S1-01 | – |
| BP-02 | S1 | P6a | App shell + design system components; installable app + safe update flow | BP-01b | F-S1-11 (Must), F-X-01, F-X-02, F-X-03, F-X-04, F-X-05, F-X-11, F-X-12, F-X-13 | – |
| BP-03a | S2 | P6a | AI platform 1: founder's own key (BYOK), model client and registry, local run log, local job queue + heartbeats, agent questions, rate limits, batches | BP-02 | F-X-07 | – |
| BP-03d | S2 | P6a | Agent platform 2: cost reservation, caps, cost meter, bulk estimate, daily cap per founder | BP-03a | F-S9-02 | GC-G3 |
| BP-03b | S2 | P6a | Agent platform 3: research through Claude web search/fetch, sources and evidence tables, quote check | BP-03d | – | GC-G1, GC-F4 |
| BP-03c | S2 | P6a | Agent platform 4: quarantined extractor, red-team starter set, public-signal fetchers | BP-03b | F-S2-11, F-X-09 | GC-G2 |
| BP-03e | S4 | P6a | Gmail core: send with our Message-ID, outbox + Sent reconcile, reply checks every 60 s, capture health, send sessions, optional Reply watcher (Apps Script), DNS-over-HTTPS helper | BP-03c | F-S4-02, F-S5-12 | GC-J1, GC-B6 |
| BP-04a | S1 | P6a | Onboarding 1: setup wizard, data notice, your company | BP-03e | F-S1-04, F-S1-08 | – |
| BP-04b | S1 | P6a | Onboarding 2: stage, sales cycle and pace, stage defaults and switch, plain-language mode, agent card, blockers | BP-04a | F-S1-05, F-S1-07, F-S1-13, F-S9-09 | – |
| BP-05a | S2 | P6a | Research engine: step 0, stage rubric and criterion checks, account researcher and criteria verifier, tiers, dedupe, recontact rule | BP-04b | F-S2-13, F-S2-16, F-S2-18, F-S2-20 | GC-J3, GC-C5 |
| BP-05b | S2 | P6a | Accounts screens: segment board, account list, ranking explained in words, bulk research start | BP-05a | F-S2-01, F-S2-02, F-S2-03 | – |
| BP-06 | S2 | P6a | Account page, people finder, evidence cards, email verification | BP-05b | F-S2-04, F-S2-05 (Must), F-S2-06, F-S2-07, F-S2-09, F-S2-22 | – |
| BP-07 | S3 | P6a | Voice, writer, draft rules, sources in drafts, reviewer agent | BP-06 | F-S3-01, F-S3-02, F-S3-03, F-S3-04, F-S3-14, F-S9-03 | GC-F1 |
| BP-08 | S3 | P6a | Daily review queue (deck, verdicts, edit, time-budget sizing, stage variants) | BP-07 | F-S1-10, F-S3-06, F-S3-07, F-S3-08 (Must), F-S3-09, F-S3-10, F-S3-13a, F-S3-19 | – |
| BP-09 | S3 | P6a | Owner approval: sequence approval, bulk approve, holds, Undo, notifications | BP-08 | F-S3-15, F-S3-17, F-S3-18 | GC-A1, GC-A2, GC-A4, GC-A5, GC-A6, GC-A9 |
| BP-09b | Ops | P6a | Ops for a static site: free hosting (staging + production), OAuth clients per environment, security headers, "Report a problem", privacy page, Search Console | BP-09 | – | – |
| BP-10 | S1 | P6a | First value end to end + 20-company benchmark | BP-09b | F-S1-06 | – |
| BP-11 | S4 | P6a | Inbox step, manual path, unsubscribe by email link, domain checks (DNS-over-HTTPS), legal identity, setup tracker, region | BP-10 | F-S4-01 (Must), F-S4-07, F-S4-08, F-S4-09 | GC-E3, GC-F2, GC-F3, GC-D6, GC-A8 |
| BP-12a | S4 | P6a | Send gate: canSend, counters, ramp, one sending device, domain guards | BP-11 | F-S4-04, F-S4-19 | GC-A7, GC-B1, GC-B2, GC-B3, GC-B4, GC-J5 |
| BP-12b | S4 | P6a | Scheduling while the app is open, sequences, message builder and threading, pause, kill switch, send confirmation | BP-12a | F-S4-03, F-S4-10, F-S4-13, F-S4-15 | GC-B5, GC-I2 |
| BP-13 | S4 | P6a | Opt-out, suppression, health guard, bounces (per founder) | BP-12b | F-S4-05, F-S4-06, F-S4-11, F-S4-16 | GC-D1, GC-D2, GC-D3, GC-D4, GC-D5, GC-D7, GC-E1, GC-E2, GC-C3 |
| BP-13b | Ops | P6a | Data-safety drills: Safari purge, restore, backup verification, quota full, opt-outs survive restore | BP-13 | – | – |
| BP-14 | S4 | P6a | LinkedIn helper (copy and open; optional fill extension) | BP-13b | F-S4-12, F-S4-18 | GC-H1, GC-H2, GC-J2 |
| BP-15 | S5 | P6a | Reply triage, reply cards, suggested replies, alerts | BP-14 | F-S5-01, F-S5-02, F-S5-03, F-S5-13 | GC-A3, GC-C1, GC-C2, GC-C4, GC-J4, GC-J6 |
| BP-16 | S5 | P6a | Booking link + booking capture from confirmation emails | BP-15 | F-S5-04 (Must), F-S5-10 | – |
| BP-17 | S6 | P6a | Meeting kits (discovery, demo), prep timing, after-call card, commitment ladder | BP-16 | F-S6-01 (Must), F-S6-03, F-S6-04, F-S6-06, F-S6-14 | – |
| BP-18 | S6 | P6a | Pipeline board, slip flag, proof library | BP-17 | F-S6-07, F-S6-08 (Must), F-S6-15 | – |
| BP-19 | S7 | P6a | Event log, stats rule, lessons + thresholds, north star, stage rules | BP-18 | F-S7-01, F-S7-02, F-S7-03, F-S7-05, F-S7-09, F-S7-11, F-S7-12 | – |
| BP-20 | S7 | P6a | LLM judges + eval and red-team suite in CI (eval sets) | BP-19 | F-S7-10, F-X-10 | – |
| BP-23 | S9 | P6a | Notifications (in-app, email to self) + data rights (export, delete: device + Drive) | BP-20 | F-S9-04 (Must), F-S9-05 | – |
| BP-24 | S1, S3 | P6b | Onboarding and review extras | BP-23 | F-S1-03, F-S1-09, F-S1-11 (Should: ⌘K and ? sheet), F-S1-12, F-S1-14, F-S3-05, F-S3-08 (Should: time estimate), F-S3-12, F-S3-13b, F-S3-16 | – |
| BP-25 | S2 | P6b | Research extras: snooze, follow, founder input, account universe, champion graph, disconfirming evidence | BP-24 | F-S2-05 (Should: buying-group view), F-S2-10, F-S2-14, F-S2-15, F-S2-17, F-S2-19, F-S2-21 | – |
| BP-26 | S4, S5 | P6b | Sending and reply extras: Outlook, other channels, bulk region, slots, not-now, OOO, no-show, referral, re-engage | BP-25 | F-S4-01 (Should: Outlook), F-S4-14, F-S4-17, F-S5-04 (Should: proposed slots), F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11 | – |
| BP-27 | S6 | P6b | Kit and pipeline extras: later-stage kits, enterprise packs, slip editing, artifacts, ask the kit, win/loss, stage patterns | BP-26 | F-S6-01 (Should: later stages), F-S6-05, F-S6-08 (Should: editing), F-S6-11, F-S6-12, F-S6-16, F-S6-17 | – |
| BP-28 | S7 | P6b | Learning extras: three-state comparisons, improvement proposals, What changed badge, variant detail | BP-27 | F-S7-04, F-S7-06, F-S7-07, F-S7-08 | – |
| BP-29 | S8, S9 | P6b | Extras: saved views and bulk triage, self-host, notification toggles, retention purge | BP-28 | F-S8-08, F-S9-01, F-S9-04 (Should: per-type toggles), F-S9-08 | – |
| BP-30 | S2, S6 | P6c | Later: own data APIs, call recording, rehearsal mode | BP-29 | F-S2-12, F-S6-10, F-S6-13 | – |
| BP-31 | S8, S9 | P6c | Later: company sign-in and data location, Google verification of our app | BP-30 | F-S8-11, F-S9-06 | – |
| BP-32 | S1, S3, S8 | P6d | Shared workspaces 1 (was BP-21): design spike for multi-person sync through a shared Drive folder, then roles, proposals, Viewer, ownership and hand-off, coaching notes, sharing levels, Owner away and recovery, audit export | BP-31 | F-S1-02, F-S3-11, F-S8-01, F-S8-02, F-S8-05, F-S8-06, F-S8-07a, F-S8-07b, F-S8-12, F-S8-14, F-S8-15a, F-S8-15b, F-S8-17, F-S8-18 | GC-A10 |
| BP-33 | S5, S8, S9 | P6d | Shared workspaces 2 (was BP-22): agency client workspaces, isolation, sign-off, client report, cross-client list, hidden reply categories, compliance review, agency billing (statements and invoices, no payment processing) | BP-32 | F-S5-09, F-S8-03, F-S8-04, F-S8-09, F-S8-10, F-S8-13, F-S8-16, F-S9-07 | – |

## Totals
- Prompts: 42 (P6a 32: backbone BP-00a…BP-03e, then features through BP-23 · P6b 6 · P6c 2 · P6d 2 shared workspaces after core, D118).
- Features: 154 IDs. P6a holds the 109 Must rows (incl. 11 F-X, F-S9-09 by D111 and the Must part of 8 split rows); P6b holds 38 Should + 8 Should parts; P6c holds 7 Later. All are built before the demo (R36).
- Guardrails: 49 GC- IDs, each with one home prompt in P6. All live before the beta.

## Not prompts (P4c steps 3–4)
- **Done before P6:** BP-00 (project setup) is complete and logged; it is not in the map. Tip library → docs/content/TIPS.md. Close-out review → docs/PROMPT_REVIEW_2026-12-01.md (all 33 required fixes applied, D115).
- **Eval sets** (AGENTS §7) → docs/spec/EVALS.md (written, D115); built and wired into CI by BP-20; first-value benchmark data by BP-10.
- **Cost + ops plan** → docs/OPS_COST.md (written, D115) with tool choices in docs/spec/TOOL_CHOICES.md (D113); includes the watch-list refresh cost at 2,000 accounts and free-source rate limits as settings (ROADMAP research tasks), and the P7 north-star and guardrail targets.
