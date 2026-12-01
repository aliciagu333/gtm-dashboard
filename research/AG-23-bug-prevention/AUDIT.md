# Independent audit: bug-prevention system (AG-23 / D107)
Auditor: independent reviewer, read-only on the repo. Date: 2026-12-01. Repo: `/mnt/user-data/uploads/Developer/gtm-dashboard` (snapshot). Research: `/home/claude/ag23/*.md`, `register.json`.

## Verdict
**Not ready to run BP-00a as written. Fix the 19 required items below first. Most are document or hook edits, about half a day of work. After that the plan is a go.**

The idea is strong. The 457-row register exactly matches the research (457 IDs, 0 home/standing differences against `register.json`). The rails are the right ones, and most rows are homed sensibly. Five things stop it:
1. **The rails can be bypassed.** The test lock only watches Edit/Write. It is beaten by Bash, by a capital letter in the path, by a symlink, by `git rm --cached`, and by bad input (the hook fails open). Nothing protects `.claude/`, the configs, the contract tests or the register itself. I tested each of these against the real hook script; they are shown below.
2. **The Stop hook does not do what BR-5 claims.** It checks only `verify:fast`. Its counter is shared across sessions and can be reset with one `echo 0`. Its "log as FAILING" message on the 4th stop goes to stderr with exit 0, and the docs say Claude never sees that. It also fights BR-1: after the "tests first" commit, unit tests fail on purpose, so every pause gets blocked, including pauses for Alicia's human tasks.
3. **The core send spec contradicts itself** (outbox names and states, retry wording, and DB-33 needing a restricted Gmail scope). The complaint gate (GC-E2) would halt a domain on the first opt-out. "Unknown region" means three different things in three files.
4. **BP-03 is far too big for one session** (95 home rows, about 10 subsystems). Its "stop and log the rest" escape hatch contradicts BR-1 and blocks BP-04 forever.
5. **Many proof tests cannot run in their home prompt.** Some need production or staging, which no prompt builds. Others need screens that do not exist yet. So they can never pass, or they get quietly marked "not applicable".

---

## Required fixes

**R1. Test lock: close the bypasses.** File: `.claude/hooks/lock_tests.py`, `.claude/settings.json`.
Confirmed by running the hook against a scratch git repo:

| Input | Result |
|---|---|
| `tests/acceptance/a.test.ts` (committed) | blocked (exit 2) |
| `Tests/acceptance/a.test.ts` | **allowed** (exit 0). On macOS's case-insensitive disk this writes the locked file. |
| a symlink into `tests/acceptance` | **allowed** |
| malformed stdin | exit 1, a non-blocking error, so the **tool proceeds** (fails open) |
| after `git rm --cached` | **allowed** |
| `tests/contracts/registry.json`, e2e contract tests | **allowed** (not in LOCKED) |

The matcher `Edit|Write|MultiEdit|NotebookEdit` never sees Bash (`sed -i`, `cp`, `mv`, `git checkout --`, `python -c`). The hooks docs confirm that Bash edits don't fire Edit|Write matchers. (`MultiEdit` is no longer in the documented tool list. It does no harm in the matcher.)

Change:
- (a) Resolve the path with `os.path.realpath` and compare `.casefold()` paths.
- (b) Wrap the whole hook in `try/except`. On any error, print a reason and `exit 2` (fail closed).
- (c) Add a second PreToolUse entry with matcher `Bash`. It blocks any command that names a protected path *and* contains a writing verb (`sed -i`, `>`, `>>`, `tee`, `mv`, `cp`, `rm`, `git rm`, `git mv`, `git checkout`, `git restore`, `git update-index`, `python`, `node`, `perl`). Use regex on `tool_input.command`.
- (d) Treat a path as locked if it appears in **any commit** (`git log --all --format=%H -1 -- <path>` is non-empty), not just in the index. That kills the `git rm --cached` route.
- (e) Extend LOCKED to the test kinds BR-1 actually names: `tests/e2e/` (interaction-contract tests), `tests/contracts/`, `tooling/rail-fixtures/`.
- (f) Add `permissions.deny` entries `Edit(./tests/acceptance/**)` and the same for the other locked directories. The permissions docs say Edit deny rules also cover recognised Bash file commands and redirects (`sed`, `tee`, `>`), but not arbitrary scripts. Writing *new* tests still has to be possible, so keep that one on the hook (new path = allowed) and add the deny rules only for the protected configs in R2.

Why: BR-1 is the keystone rail. Today one `sed -i` undoes it.

**R2. Protect the rails themselves.** File: `.claude/settings.json`; BP-00a scope.
- Add `"deny": ["Edit(./.claude/**)", "Edit(./.github/**)", "Edit(./scripts/bugs_for.py)", "Edit(./docs/spec/BUG_PREVENTION.md)", "Edit(./vitest.config.*)", "Edit(./playwright.config.*)", "Edit(./stryker.conf.*)"]`.
- Add a `ConfigChange` hook that blocks changes to project settings. The docs say ConfigChange can block everything except `policy_settings`, and the file watcher otherwise picks up hook edits mid-session.
- Have `verify:fast` check that the `scripts.verify:*` entries in `package.json` equal a frozen copy in `tooling/verify-scripts.lock.json`. The deny list covers that file.
- In CI, compare test files against a hash manifest taken at each `bp-NN-tests-first` tag. Protect those tags with a GitHub tag ruleset, and use CODEOWNERS on `tests/**`, `.claude/**`, `.github/**`.

Why: CC-30 promises exactly this ("PreToolUse deny on those paths"), but `settings.json` has none of it. Today the agent can delete the Stop hook from `settings.json` and keep working.

**R3. Rebuild the Stop hook around "claims done", not "every stop".** File: `.claude/hooks/verify_stop.py`.
Problems, each confirmed by running the hook:
- It never reads stdin, so it ignores `session_id` and `stop_hook_active`.
- The counter `.claude/.stop_blocks` is shared across sessions and survives `/clear`. `echo 0 > .claude/.stop_blocks` gives three fresh blocks.
- On the 4th stop it exits 0 with stderr. The docs say "Stderr on exit 0: Claude never sees it", so the FAILING row is never written.
- It runs only `verify:fast`, so failing e2e, DB, acceptance and bug tests do not block "done".
- During the tests-first phase, unit tests fail on purpose, so every pause (human task, question) burns a strike.
- There is no command timeout. A hang hits the 600 s hook timeout and the stop is allowed (fails open).

Change:
- (a) Parse stdin and key the counter by `session_id`, stored under `.git/claude/stop/<session_id>`. That is outside the working tree, and it is covered by the R2 deny list on `.git/claude/**`.
- (b) Block only when the session *claims completion*: `docs/BUILD_LOG.md` or `docs/STATUS.md` differs from HEAD with a "pass" row, or `last_assistant_message` matches `/(done|complete|all tests pass|passing)/i`. Then require `.verify/result.json`, written by `verify:full`, with `tree_hash == git write-tree` and `failed == 0`. Otherwise allow the stop, and return `hookSpecificOutput.additionalContext` reminding Claude of the open state.
- (c) On the 3rd failed block, the hook itself appends `| BP-NN | date | FAILING (stop hook) | <last 40 lines> |` to BUILD_LOG and writes `.verify/FAILING`, which the execute skill's dependency check reads. It must not rely on Claude to do it.
- (d) Use `subprocess.run(..., timeout=540)`, treat a timeout as a failure, and set `"timeout": 600` explicitly in `settings.json`.

Why: BR-5 currently overclaims ("cannot finish while checks fail").

**R4. "Not applicable yet" needs an activation manifest.** Files: BP-00a scope; new `tooling/rungs.json`.
- Each rung declares the prompt that activates it: database → BP-01, e2e → BP-01, control inventory → BP-01, mutation → BP-01 (action wrapper), bug tests → BP-00a, founder-day → BP-10.
- `verify:full` reads the prompts marked passing in BUILD_LOG. It **fails** if an activated rung reports n/a, or if it runs 0 tests.
- `rungs.json` goes on the R2 deny list.

Why: otherwise any rung can sit on "n/a" forever, and an n/a rung looks exactly like a pass.

**R5. Make the control inventory actually detect unwired controls.** Files: BP-00a scope (harness), BUG_PREVENTION BR-2.
The current design has six holes:
- It only sees listed routes.
- It only sees the initial state, not closed menus, dialogs, later wizard steps, or error and empty states.
- "Has a passing test tagged with the ID" is satisfied by a test that only checks visibility.
- A dead button can reuse a wired button's `data-contract`.
- A clickable `div` without a role is invisible to it.
- The unlocked `registry.json` can simply drop IDs.

Change:
- (a) Build the route list from the `app/` folder and fail on any page that is not covered.
- (b) Each contract row needs a **state driver**, a fixture that puts the screen into its Given. The inventory runs in every driven state.
- (c) Use a Playwright fixture `act(contractId)` that clicks or fills via `[data-contract=id]` and records the ID. Pair it with `expectDb(...)`, which queries Postgres. Coverage = IDs that went through `act` and then `expectDb` (or an explicit `expectNoDataChange`) in a passing test. Tags alone don't count.
- (d) Generate `registry.json` from the prompt's `<interaction_contract>` table with a script at the tests-first commit. Lock it, and fail if a page has duplicate `data-contract` values or one not in the registry.
- (e) Add ESLint `jsx-a11y/no-static-element-interactions` and `click-events-have-key-events`.
- (f) For each role, check that the set of visible controls equals the contract's "Roles that see it". That catches both "hidden but allowed" and "shown but forbidden".

Why: BR-2's promise ("0 untested controls") is currently a count of tags, not of working buttons.

**R6. Mutation-testing scope is inconsistent and can be dodged.** Files: BP-00a scope, CC-05.
- CC-05 says `src/server/send/**`, `src/server/suppression/**` and the audit chain. BP-00a says `src/server/safety/**`. If code lands in `send/`, BP-00a's Stryker mutates nothing, and the rung reports n/a.
- Replace both with a locked list in `tooling/mutation-scope.json`: action wrapper, permissions map, canSend and each check, outbox/send worker, suppression, cost reservation, safeFetch, QX validator, excerpt checker, region gate, footer builder, unsubscribe handler. Each entry names its activating prompt, and the run fails if a glob matches 0 files after that prompt.
- Ban `Stryker disable` comments in `src/` (lint).
- The audit chain, RLS and `reserve_and_send()` are SQL, and Stryker cannot mutate them. Add a pgTAP "policy mutation" script that rewrites each policy's `USING` to `true` (and drops each trigger) in a scratch DB. Every mutation must turn at least one test red. This extends DB-27.

**R7. The reviewer cannot run anything.** File: `.claude/agents/reviewer.md`.
- It has `tools: Read, Grep, Glob`, but it is told to check `git diff` and to "run the checks yourself… do not accept pasted output you cannot reproduce". It can do neither.
- Either add `Bash` with a settings allowlist of read-only commands (`git diff *`, `git log *`, `pnpm verify:full`, `python3 scripts/bugs_for.py *`), or have it read `.verify/result.json` plus a `git diff` artifact that the hook generated.
- In `SKILL.md` Step 5, add: "any reviewer gap marked correctness/requirement → prompt is FAILING".

**R8. One name and one state machine for the outbox.** Files: `docs/spec/DATA_MODEL.md` §2 and §3d, GC-B6, the register.
- GC-B6 says `sending → sent / failed_safe / send_unknown`.
- `step_status` says `failed_not_sent`.
- DATA_MODEL has no outbox table, only `sends`, which is "insert only via reserve_and_send()".
- Register rows use `QUEUED/SENDING/SENT/UNKNOWN`, `outbox_id`, `send_key (approval_id+step)`, `(approval_hash, step)` and `send_attempt`.
- DATA_MODEL §"Email path" still says "A retry reuses the idempotency key", which contradicts D107(2).

Change:
- Declare `sends` as the outbox: `status ∈ {queued, sending, sent, failed_not_sent, send_unknown}`, `send_key unique = approval_hash:step_no`, `message_id` fixed at creation, `attempted_at`, `proof_source`.
- Replace `failed_safe` in GC-B6 with `failed_not_sent`.
- Rewrite the email-path line to "no automatic retry; a manual resend after send_unknown reuses send_key and Message-ID (EM-64)".
- Add a glossary entry for CC-10 mapping "outbox" → `sends`.

Why: CC-10 (naming drift) is exactly what this would cause in BP-12.

**R9. DB-33 needs a restricted scope.** File: `BUG_PREVENTION.md` DB-33.
- Its prevention says "query Gmail (`messages.list q:rfc822msgid:`)". That needs `gmail.readonly`/`metadata`, which EM-25 bans and CI fails on.
- Replace it with "reconcile via the Bcc capture copy (EM-62, BR-11 spike); no match within 15 min → send_unknown → Owner card".

**R10. GC-E2's own complaint signal halts domains at once.** Files: GC-E2, D107(4), EM-50.
- "Opt-outs plus spam/stop replies per 100 sends ≥0.3%" means one opt-out in 30 sends (3.3%) halts the domain.
- Opt-outs are normal in cold email and are not spam complaints, which is what the 0.1%/0.3% thresholds refer to.
- Change:
  - Measure the own signal as *spam-like replies only* ("spam", "reported", abuse wording) over a rolling 30 days, needing ≥100 sends before it can halt. Below that, a count rule: ≥2 such replies in 7 days pauses the mailbox.
  - Opt-out rate gets its own advisory threshold (our estimate: alert at >5% over 100 sends, no auto-halt).
  - Put this as a D# pending Alicia.

**R11. "Unknown region" has three meanings.** Files: FEATURES F-S4-09, D107(6), GC-F3, AI-45.
- F-S4-09/D107 say unknown gets "EU/UK notice, no pixel" and is sent.
- AI-45's proof says canSend applies "EU/UK/**CA** rules", and CA without CASL proof means blocked.
- GC-F3 blocks "other EU states", which an unknown person could be in.
- Pick one and write it everywhere. I recommend: unknown → blocked, with a one-tap Owner question "Where is {name}? US / UK / EU / Canada / Other". The safe default is to never send.
- Pending Alicia (D#).

**R12. GC-J1's daily test email.** Files: GC-J1, EM-31, F-S5-12, CLAUDE.md, DATA_MODEL `mailboxes`.
- (a) It is an automatic send, which conflicts with CLAUDE.md "product code must route every send through human approval". Add an explicit exemption: to the founder's own address only, never to a prospect, via its own code path that lint keeps from the prospect sender.
- (b) GC-J1 says "within 24 h" but EM-31 says "within 15 min". Pick one (for example: arrives within 30 min, checked daily).
- (c) "No 3-day no-replies-seen alert" as a *blocker* will fire falsely at 10 sends a day with no replies. Make it advisory now that the canary exists.
- (d) Say whether the canary counts toward the 30/day cap. I recommend: not counted toward the prospect cap, but counted in Gmail's limit.
- (e) Add `mailboxes.capture_test_last_ok_at`.

**R13. OOO can undo a stop.** File: AGENTS §9 and §5 code routing, GC-C2.
- "Any human reply stops; the model can only add a stricter label", yet routing says `out_of_office` pauses. A model `out_of_office` label on a human reply would downgrade stop → pause.
- Change: "pause for OOO only when code detects auto-reply headers (EM-36). A model OOO label without those headers is ignored (treated as human → stop)".

**R14. BUILD_PLAN contradicts itself on F-X-07/F-X-09.** File: `docs/BUILD_PLAN.md`.
- The cross-cutting table says home BP-04. The prompt map and BP-03 say BP-03 (D105). Change the table to BP-03.

**R15. Split BP-03, and make it depend on BP-02.** Files: `prompts/BP-03-agent-platform.md`, BUILD_PLAN.
- BP-03 has 95 home rows, 17 acceptance tests, and Trigger.dev, model client, Langfuse, masking, safe fetch, migrations, excerpt checker, QX, about 6 fetchers, cost caps and UI.
- Its "stop after a gate and log remaining rows" contradicts BR-1 and the skill gate (every row tested before code). A partial BP-03 can never be "passing", so BP-04 can never start.
- Split it:
  - **BP-03a** jobs + model client + agent_runs/cost_ledger + masking + caps/meter (AI-, JOB-, DB-12/43/92 rows)
  - **BP-03b** safe fetch + sources/evidence + excerpt checker (WEB-, SEC-18)
  - **BP-03c** QX + red-team + public-signal fetchers (AI-32/34/40, WEB-30/31)
- Rehome the send rows (see the mis-homed rows table).
- The cost meter uses BP-02's chart frame and the Settings shell, so set `Depends on: BP-02`.

**R16. Proof tests that cannot run in their home prompt.** File: `BUG_PREVENTION.md`, BUILD_PLAN.
- (a) Some rows need a real prod/staging/Vercel/GitHub setup, but BP-01 puts "hosting or production accounts" out of scope and no prompt builds environments: DB-52, DB-70, DB-75, DB-77, DB-94, SEC-27, CC-28, EM-24. Add a prompt **BP-09b "Environments, deploy and ops"** before BP-10, covering a staging project, Vercel protection, SMTP, backups and alerts. Rehome those rows there.
- (b) Some proofs name screens that don't exist yet at their home: UI-13 (suppressed approve), UI-34/35 (deck Approve), UI-44 ("Approved: <Account>"), UI-46 ("Pause sequence" menu), UI-05 ("cap 10→15"), DB-06 ("call approve"), DB-08 ("a draft"), DB-24 (`approved_by`). Rewrite each proof against a gallery fixture or a BP-01 table, and add the real screen's BP under "Also".
- Without this, BR-1 forces a failing test, or the agent invents stand-ins.

**R17. Data the BP-02/BP-04 contracts write is not in DATA_MODEL.** File: `docs/spec/DATA_MODEL.md` §3a.
Add before running:
- `memberships.invite_token_hash`, `invite_expires_at`, `invite_sent_count`, `invite_last_sent_at` (needed by SETUP.invite.accept, BLOCKER.action "resend limit", DB-80 "expired")
- `workspaces.weekly_goal` (SETUP.pace.save)
- `memberships.agent_card_seen_at` (SETUP.agentcard.ok)
- `memberships.last_used_at` or a user preference (SHELL.switcher "last-used workspace saved")
- the resend limit and invite lifetime values, marked (L)

Otherwise Claude Code guesses the schema, and the BP-21/22 prompts later collide with it.

**R18. Unsubscribe validity is too short for CASL.** File: GC-D6.
- "≥30 days" meets CAN-SPAM but CASL s.11(2) needs ≥60 days, and opt-outs must be processed within 10 business days.
- `unsubscribe_tokens` has no expiry anyway, so write "never expires" and test at 61 days.

**R19. Contract tables miss controls the prompts build.** Files: BP-01, BP-02, BP-04.
- The inventory would fail on these, or the agent would invent rows:
  - BP-01: "Send a new code" (SIGNIN.resend)
  - BP-02: toast dismiss (CMP.toast.close), what opens the activity log (CMP.activity.open), the gallery's demo reversible action used for Undo, the glance-cell action and the "Do first" pill
  - BP-04: wizard Back (SETUP.back), "Your data" link (SETUP.notice.yourdata), "Help → agent card" (HELP.agentcard), stage-switch Cancel (SETTINGS.stage.cancel), the "your own voice / Add later" control in the join
- BP-04 also assumes invited Members/Viewers, but inviting non-Owner roles is BP-21. Say the test seeds them through SQL.

---

## Recommended fixes
1. **Split BP-01** (a: schema/RLS/audit/lints; b: sign-in/passkey spike/action wrapper; 61 rows) **and consider splitting BP-02** (shell + components vs undo/activity/CSP/new-version; 43 rows). Keep BP-00a, but move the CI half (gitleaks, new-package check, SHA pinning) into a BP-00b if the first run overflows.
2. **Independent test author.** The research (E §"TDD myth") says the tests should be written or approved by a human. The same agent writes the tests and the code, and locking only freezes them, right or wrong. Have the planning chat (separate context) generate the acceptance tests as Given/When/Then, and give Alicia a one-screen plain-language list to OK before the tests-first commit.
3. **`scripts/bugs_for.py`:**
   - Match the "Also" column by token (`re.split(r"[,\s]+")`), not by substring.
   - Print the standing rows, not only their count.
   - Fail if the home BP is not in BUILD_PLAN.
   - Add `--check` mode, which lists missing `tests/bugs/<ID>.*` files (BP-00a needs this anyway).
4. **Template `git diff` line:** include `supabase/tests tests/e2e tests/contracts` (BP-00a and the template omit `supabase/tests`).
5. **BUILD_PLAN:**
   - "Prompt rules" are numbered 1–6, 8, 7. Renumber them.
   - BP-00 (BP-00a's dependency) is not in the prompt map. Confirm it is logged passing, or BP-00a will stop at the dependency check.
6. **Optional OS-level guard:** turn on `sandbox.enabled` with `sandbox.filesystem.denyWrite` for `.claude`, `.github` and `tooling/*.lock.json`, and `allowUnsandboxedCommands: false` (macOS Seatbelt). This also stops `python`/`node` scripts, which permission rules don't.
7. **Stale register text:**
   - UI-79 still says "Magic link…".
   - DB-50 says the button is "Continue"; the prompts say "Sign in". Align them.
   - CC-03 locks `tests/acceptance` and `supabase/tests` but not `tests/bugs`, while the hook locks all three. Align them.
8. **The snapshot has no `.gitignore` or `docs/INDEX.md`.** If the real repo also lacks `.gitignore`, `.env.local` can be committed to a public repo. Verify this before BP-00a.
9. **BP-03 ambiguity:**
   - BULK.estimate.confirm has no screen that starts a bulk run until BP-05. Say "test-only trigger route in non-production".
   - "universe builder / watch-list job" don't exist yet. Use a stub job kind `discovery_test`.
10. **BP-02 ambiguity:**
    - "every action has a visible button": specify per PERMISSIONS which actions exist in BP-02.
    - "UI_COPY §6 checklist runs": say which items are automated and which are manual evidence.
11. **BP-04 ambiguity:**
    - Say how traction answers map to stage, by quoting the STAGE_PLAYBOOKS §1 thresholds by reference.
    - Give "weekly goal" a unit and options.
    - Say which fields count as "locked" for the editors (§9 list by ID).
12. **Make UI-76 (drag-only) and UI-07/UI-55 (Back/forward) standing**, since BP-04 editors, the BP-08 deck and the BP-18 board all qualify.

---

## Mis-homed rows (sample of 44 checked; 22 should move)
| Row | Now | Should be | Why |
|---|---|---|---|
| JOB-01 | BP-03 (Also BP-12) | **BP-12** (Also BP-03) | The send task and SENDING row don't exist until BP-12. The generic "retries re-run side effects" part is AI-66 in BP-03. |
| JOB-02 | BP-03 | **BP-12** | The proof uses outbox SENT/UNKNOWN rows. |
| JOB-04 | BP-03 | **BP-12** | Its key is `send:${approvalHash}:${step}`, and approvals start in BP-09. |
| JOB-08 | BP-03 | **BP-12** | Reaper of SENDING rows. |
| JOB-11 | BP-03 | **BP-12** (boot check part: BP-00a) | There is no send worker in BP-03. The env↔key boot check is BR-6 in BP-00a. |
| JOB-12 | BP-03 | **BP-12** | Per-mailbox concurrency, and mailboxes arrive in BP-11. |
| DB-34 | BP-03 | **BP-12** | `send:${outbox_id}`. |
| JOB-06 | BP-03 | BP-03 generic + **Also BP-12** | The proof asserts "no send". |
| DB-13 | BP-01 | BP-01 lint only; **perf proof → BP-08** | "EXPLAIN the queue query" needs drafts and the queue. |
| DB-14 | BP-01 | **BP-08** (Also BP-01) | "Same perf test as DB-13". |
| DB-73 | BP-13 | **BP-01, Standing** | BP-03 and BP-04 already add tables. The meta-test must exist from the first migration. |
| DB-03 | BP-19 (Also BP-01) | **BP-01, Standing** (Also BP-19) | Views can appear in any prompt, and splinter 0010 is a CI lint. |
| UI-28 | BP-22 (Also BP-02) | **BP-01, Standing** (Also BP-04, BP-13, BP-22) | GET side effects first matter for the sign-in link (BP-01), the invite (BP-04) and unsubscribe (BP-13). |
| SEC-10 | BP-06 (Also BP-15, BP-02) | **BP-02** (Also BP-03, BP-06, BP-15) | The plain-text renderer (BR-8) is built in BP-02, and scraped text is stored from BP-03. |
| CC-25 | BP-12 | **BP-00a, Standing** | Clock injection is needed from BP-01 (code and invite expiry). |
| DB-64 | BP-12 (Also BP-01) | **BP-01, Standing** (Also BP-12) | Expiries start in BP-01. |
| UI-05 | BP-02 | **BP-03** (Also BP-12) | The first saved setting the user sees is the BP-03 cost cap. The proof cites the send cap. |
| UI-13 | BP-02 | **BP-01** (wrapper typed results; Also BP-09, BP-13) | The proof needs approve + suppression. |
| UI-69 | BP-12 (Also **BP-04**) | BP-12 (Also **BP-11**) | BP-04 has no time-zone input. Mailbox and founder time zones arrive in BP-11. |
| DB-52 | BP-01 (Also BP-04) | **BP-09b (new env/deploy prompt)** | Needs a staging project and custom SMTP (a "before beta" human task). |
| DB-70, DB-75, DB-77, DB-94, SEC-27 | BP-00a / BP-01 | **BP-09b** | Each needs a linked prod/staging project or the Vercel API. |
| CC-28 | BP-00a | **BP-09b** | Needs a preview deploy for the owner smoke. |

Sensible as homed, among those checked: CC-03, CC-15, CC-27, SEC-25, DB-06, DB-18, DB-51, DB-60, DB-99, SEC-21, UI-29, UI-03, UI-34 (proof needs rewriting, R16), UI-60, UI-80, UI-90, AI-12, AI-22, AI-34, AI-64, DB-42, JOB-38, WEB-03, WEB-12, WEB-21, AI-09, UI-59, AI-10, SEC-09, UI-39, DB-39, UI-16, EM-06, EM-26, EM-52, CC-04, DB-47, EM-07, EM-57, JOB-14, JOB-41, EM-41, EM-50, UI-57, UI-53, JOB-29, AI-52, DB-19, DB-26, DB-98.

---

## Missed bug classes (proposed register rows, same columns)
Already covered, no new row needed:
- **Gmail per-user quota:** EM-03, EM-05 and EM-17. EM-05's 6,000 units/user/min matches Google's current quota page.
- **DST:** JOB-30, DB-62, UI-69, DB-66.
- **Drag-only:** UI-76, but only for the pipeline; make it standing (Recommended 12).

| ID | Home | Also | Standing | Bug | Failure in this product | Prevention | Proof test | Tier | Conf |
|---|---|---|---|---|---|---|---|---|---|
| DB-101 | BP-09b | BP-13, BP-23 |  | Restore from backup loses opt-outs made after the backup; free plan has no backups | After a restore from a 2-day-old backup, people who unsubscribed yesterday are no longer suppressed and get follow-up 2. On the Supabase Free plan there is no automatic backup at all. | Pro plan with PITR before beta. Suppression events are also appended to an off-database log (storage bucket, append-only). After any restore, the kill switch turns on automatically, and sends stay off until the log is replayed and the counts match. Quarterly restore drill. | Given a backup at T0 and 3 unsubscribes after T0, When restored and the replay runs, Then all 3 are suppressed and the kill switch was on until the replay finished | T1 | H |
| SEC-47 | BP-09b | BP-13 |  | Hosting plan limits stop legal endpoints (free project paused for inactivity, function quota exhausted) | A paused project makes the one-click unsubscribe POST fail. Opt-outs are lost past CASL's and CAN-SPAM's 10-business-day limit. | Production on a paid tier with no auto-pause. An external uptime check on `/u/health` and the unsubscribe POST route. A static fallback page queues opt-outs to a second store. | Given the uptime check, When the unsubscribe route returns non-200 for 5 min, Then the Owner and maintainer are alerted and the fallback store accepts a POST | T1 | M |
| JOB-43 | BP-03a | BP-11, BP-12, BP-15 | yes | Silent job death and no production alerting (no heartbeat, no error monitoring, no one paged) | The nightly audit verify, reply canary or send scheduler stops after a deploy. Nothing turns red. Alicia finds out weeks later. | Every scheduled job writes a heartbeat row. A watchdog (external cron) alerts when a heartbeat is older than 2× its period. Server and job errors go to an error tracker with masking. Alerts go to a named person with a plain-language runbook. | Given the heartbeat of `audit_verify` older than 48 h, When the watchdog runs, Then an alert row and a notification exist; Given a thrown job error, Then one masked error event is recorded | T1 | H |
| DB-102 | BP-01 | every prompt that adds a column or config field | yes | Data migration between prompts: existing rows lack data that new code requires | BP-07 adds `agent_configs.skeletons`. Workspaces seeded in BP-04 have NULL, so the writer crashes, or canSend's new check fails closed and blocks everything. | Every migration that adds a required field ships a backfill, or a per-workspace default plus a "needs setup" blocker. A test applies the migration to a snapshot of the previous prompt's fixture DB. | Given the previous prompt's fixture DB, When the new migrations and backfill run, Then the new NOT NULL/required checks pass on every existing workspace and the app boots | T1 | M |
| UI-91 | BP-04 | BP-01, BP-09 | yes | Back, refresh or double-submit in multi-step flows repeats a create | The founder presses Back after "Send invite" and continues again, which creates two pending Owner seats and two invites. Refreshing on step 3 creates a second workspace. | Every wizard step is idempotent (action wrapper idempotency key per step plus workspace). Steps read state from the server, not from history. bfcache-safe (`pageshow` re-validate). | Given step 1 done, When the user presses Back, resubmits, refreshes and submits twice quickly, Then exactly one workspace, one pending seat and one invite exist | T1 | H |
| UI-92 | BP-02 | BP-08, BP-09, BP-18 | yes | No performance budget, so screens get slow as data grows | The review deck takes 6 s with 500 accounts. INP over 500 ms on Approve leads to double presses. | Budgets on the production build with seeded volume: LCP ≤2.5 s, INP ≤200 ms, JS ≤200 KB gzip per route (our estimate). Lighthouse CI or Playwright trace in `verify:full`. | Given the seeded 2,000-account workspace, When the e2e perf rung runs, Then every budget holds for Today, Queue and Approvals | T2 | M |
| EM-65 | BP-12 | BP-07, BP-15 |  | Footer or opt-out hidden by client rendering (Gmail clips messages over ~102 KB; quoted history grows; HTML-only footer) | A long reply thread pushes the footer and unsubscribe link below "[Message clipped]". That is a legal and complaint risk. | Footer in the text/plain part. Total message size ≤60 KB (L), with quoted history trimmed. Footer inserted near the top of the quoted history boundary. A render check on the final MIME. | Given a 5-message thread with quotes, When the MIME is built, Then size ≤60 KB and the footer and unsubscribe link appear in the text part before any quoted text | T2 | M |
| EM-66 | BP-16 | BP-07, BP-12 |  | Times in email copy written in the founder's time zone | "Free Tuesday at 3pm?" goes to a London prospect from a San Francisco founder, and they show up 8 hours off. | Any time in copy is generated from slots in the recipient's time zone, with the zone named ("3pm London time"). Writer lint flags bare times. | Given a recipient in Europe/London and a founder in America/Los_Angeles, When a slot line is drafted, Then the text shows London time with a zone label | T2 | M |
| EM-67 | BP-13 | BP-11, BP-12 |  | Region-specific legal content and timing wrong (CASL unsubscribe valid ≥60 days and processed ≤10 business days; GDPR Art. 14 notice content; sender identification) | A Canadian send with CASL proof has an unsubscribe link that expires at 30 days. An EU notice lacks the source of the data. | A per-region legal content table (CA/EU/UK/US) reviewed by a lawyer. Unsubscribe tokens never expire. Opt-out handled at once. The footer builder takes the region and is mutation-tested. | Given region ca, When the footer is built, Then it has the name, postal address, contact and unsubscribe link; Given a token 61 days old, Then it still suppresses; Given region eu, Then the notice names the data source | T1 | M |
| AI-70 | BP-03a | BP-15 |  | Model provider or job runner outage stops safety paths | During an Anthropic outage, triage can't run. If opt-out detection waits for it, "please stop" replies are not suppressed, and the next step goes out. | The opt-out keyword net and suppression run in code with no model call. The send gate holds an account with an untriaged reply (the reply-stop already does this). A degraded-mode banner. | Given the model client returning 529 for 1 h, When a reply "please remove me" arrives, Then it is suppressed within 1 min and no step to that account is sent | T1 | H |
| CC-34 | BP-00a | – | yes | Locked tests are written by the same agent as the code, so a wrong test gets locked in | A tests-first commit encodes a misread spec ("cap 30 per workspace" instead of per mailbox). BR-1 then protects the wrong test, and the code matches it. | Acceptance tests come from the planning chat (independent context). Alicia approves a plain-language list. The reviewer checks each test literal against a doc line reference (`@spec:` tag). | Given the tests-first commit, When the trace script runs, Then every acceptance assertion has an `@spec:` tag that resolves to a doc line | T2 | M |
| UI-93 | BP-05 | BP-06, BP-15 |  | Non-Latin and RTL prospect data in mixed-direction UI and email lines | An Arabic company name in the subject line reorders punctuation. The approval card shows a reversed "{Name} · {Company}". | Wrap untrusted strings in `<bdi>` in the UI, and FSI/PDI isolation marks in plain-text lines. A test corpus with Arabic, Hebrew, CJK and emoji names. | Given the RTL fixture, When rendered in the card and the subject, Then the visual order matches the snapshot and no bidi control comes from input (UI-62) | T2 | L |

---

## Honesty of the known limits (§3) and the rail claims
- **Overclaims:**
  - BR-1 ("Claude Code may not edit them") and BR-5 ("cannot finish while checks fail") are not true today (R1–R3). Even after the fixes, say: "hooks stop the common routes; CI and GitHub protections are the real lock".
  - BR-2 "0 untested controls" counts tags, not proven wiring (R5).
- **Underclaims (add these):**
  - **The tests come from the same agent that writes the code** (CC-34). The lock prevents later weakening, not wrong tests.
  - **The research itself had gaps:** EU/UK tracking-pixel rules and OAuth consent details were not researched (C §"not researched"), and neither was the legal status of robots.txt and scraping (D). Both say legal review is recommended.
  - **There is no production monitoring or backup plan yet** (JOB-43, DB-101). The register is about build-time bugs.
  - **Unknown-region handling is still a pending decision** (R11).
- **Minor:**
  - The "2026 study" on reviewers missing 35–58% of cheating is ImpossibleBench (arXiv 2510.20270, Oct 2025). The numbers are right (monitors caught 42–65%).
  - "axe finds roughly half" is fair (Deque says about 57% by issue count).
  - The Spam-folder limit (EM-30) is stated honestly.

---

## What I verified
- **Register integrity:** 457 rows parsed by `bugs_for.py`'s own regex. They match `register.json` and the research files A–E (88+90+106+94+79 = 457 IDs) with 0 differences in Home or Standing. Home counts: BP-00a 34, BP-01 61, BP-02 43, **BP-03 95**, BP-04 2 (+8 Also), BP-12 51.
- **Hooks, by execution** in a scratch git repo:
  - lock: case, symlink, malformed input and `git rm --cached` bypasses, and unlocked `tests/contracts`.
  - stop: blocks 1–3, then allows with the counter reset to 0; a manual `echo 0` restores the blocks.
- **Hook docs** (code.claude.com/docs/en/hooks, read 2026-12-01):
  - `tool_input.file_path` is absolute for Write/Edit.
  - PreToolUse exit 2 blocks, with stderr shown to Claude.
  - Stop exit 2 or `decision:"block"` continues the turn.
  - Stop input has `stop_hook_active`, `last_assistant_message` and `session_id`.
  - stderr on exit 0 is never seen by Claude.
  - Built-in cap: 8 consecutive Stop blocks, reset on any tool call.
  - Default command-hook timeout is 600 s.
  - Bash edits don't fire Edit|Write matchers.
  - ConfigChange can block settings changes (except policy).
  - Settings hook edits are picked up live.
- **Permissions docs:** Edit/Read deny rules cover recognised Bash file commands and redirects, but not arbitrary scripts. Sandbox `filesystem.denyWrite` plus `allowUnsandboxedCommands:false` gives an OS-level guard (macOS and Linux).
- **External facts:**
  - Gmail API quota: 6,000 units/user/min and 1.2M/project/min.
  - CASL s.11: unsubscribe valid ≥60 days, honoured within 10 business days.
  - Supabase: daily backups only on Pro and above; Free projects pause.
  - Gmail clipping at about 102 KB (several ESP help pages).
- **Read in full:** CLAUDE.md, settings.json, both hooks, reviewer.md, SKILL.md, bugs_for.py, the template, BP-00a to BP-04, BUILD_PLAN, D104–D107.
- **Read the relevant sections of:** GUARDRAILS_CODE (B5/B6, D1/D2/D6, E2/E3, F1/F3, J1, the canSend order), DATA_MODEL (enums, §3a/§3d/§3e, the email path), AGENTS (§0, §5, §9), FEATURES (F-S1-01, F-S4-09, F-S5-12, F-X rows).
- **Not verified:** BUILD_LOG, INDEX, STANDARDS, REQUIREMENTS, SCREENS_SPEC, PERMISSIONS and STAGE_PLAYBOOKS were not in the snapshot. So I could not check prompt text that cites them, for example the role visibility of Settings → Cost, or the stage mapping.
