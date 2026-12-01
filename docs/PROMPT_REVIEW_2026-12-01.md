# Independent review of the build prompts (BP-00 … BP-31)
> Reviewer: independent agent, did not write any of this · Date: 2026-12-01 · Scope: CLAUDE.md, docs/BUILD_PLAN.md, BUG_PREVENTION §1–§3 plus `bugs_for.py` for every prompt, prompts/_TEMPLATE.md, all 38 prompt files, DATA_MODEL, GUARDRAILS_CODE, AGENTS, LEARNING, LINKEDIN_HELPER, FEATURES, SCREENS_SPEC, PERMISSIONS, STAGE_PLAYBOOKS, UI_COPY, DECISIONS D100–D112

## Verdict
**Not ready to run "in one shot". Fix first, then run.** The set is unusually strong: every FEATURES and GC ID has a home, the rails are serious, and most acceptance tests trace straight to the FEATURES and GC "Test" columns. But several problems would stop or mislead Claude Code partway through:
- **Missing inputs.** Some files and decisions the prompts depend on do not exist yet: `.claude/settings.json` and the hooks, EVALS.md, TIPS.md, OPS_COST.md, and the D# rows for vendor choices.
- **Tables used before they exist.** Some tables and functions are used by a prompt that runs before the prompt that creates them (agent_questions, events, notifications_outbox, suppression, unsubscribe tokens, stage config tables, kill switch). BP-09b goes further: it tests opt-out and mail-provider behaviour that only exists after BP-11–BP-13.
- **Rule conflicts.** Three conflicts touch the hard rules:
  - CLAUDE.md and BR-6 forbid every automatic email, yet the product needs sign-in, invite and alert emails.
  - "Wrong person" is global suppression in some docs and the workspace do-not-contact list in others (D101).
  - Several contract role columns contradict PERMISSIONS. BP-21's per-cell test will then fail against tests that are already locked.
- **Too big.** BP-12 (81 bug rows) and BP-03a (67) are over the size rule. BP-00a, BP-02, BP-04 and BP-11 each cover too many subsystems for one session.

None of this needs a redesign. All 33 required fixes are edits to prompts or docs, or ordering changes. Most are under 10 lines each.

## Required fixes
Each item gives the file, the exact change and why. "Create in BP-X" means: add a `Migrations:` bullet to BP-X's scope and a matching step gate, and drop or turn into a re-test the later prompt's creation of the same thing.

### A. Missing inputs (blockers before the prompt that needs them)
1. **.claude/settings.json, .claude/hooks/{lock_tests,verify_stop,fingerprint,block_config_change}.py, .gitignore** (repo root).
   - **Problem:** These are absent from this snapshot, and `validate_context.py` reports FAIL on all of them. BP-00a says they are "written and locked" and must not be edited, and BR-1 and BR-5 depend on them.
   - **Change:** Confirm they exist in the real repo. If they do not, write them in the planning chat before BP-00a, or change BP-00a's context to "create them in step 7". Either way, add to BP-00a's scope the skill's own dependencies: `pnpm verify:set-bp`, `.verify/current_bp` and `.verify/FAILING`. SKILL.md step 1 uses all three, and no prompt builds them.
2. **docs/spec/EVALS.md** (missing).
   - **Problem:** BP-07 needs the voice label set and the seeded bad-draft set. BP-15 needs the reply set of 100 or more. BP-20 needs the golden sets. BP-24 needs the edit set.
   - **Change:** Write EVALS.md in P4c close-out, before BP-07. Add `Depends on: docs/spec/EVALS.md exists` to BP-07, BP-15, BP-20 and BP-24.
3. **Vendor decisions (DECISIONS.md).**
   - **Problem:** No D# rows exist for four sets of choices:
     - the email-verification vendor (BP-06)
     - the mail provider (BP-11, D109)
     - the hosting and database tier, sign-in email sender, error tracker and uptime monitor (BP-09b)
     - the default daily cost cap (BP-03a)
   - The prompts say these were "recorded by the planning chat before this prompt runs".
   - **Change:** Add those D# rows now, as D112 requires (Claude chooses from evidence). Alternatively, rewrite each prompt's step to "choose from evidence and record a D# (D112) as step 2, before any code".
4. **docs/OPS_COST.md and docs/content/TIPS.md** (missing).
   - **Problem:** BUILD_PLAN "Not prompts" makes OPS_COST.md the source of internal defaults:
     - the default `cost_cap_usd`, which BP-03a needs and no doc gives
     - free-source rate limits (BP-03b, BP-25)
     - the cost of refreshing the watch list (BP-25)
   - BP-24 reads TIPS.md.
   - **Change:** Write both files before BP-03a and BP-24 respectively, and cite them in those prompts' context.

### B. Order and dependencies (used before created)
5. **Stage config tables.**
   - **Problem:** BP-04 seeds agent_configs, icp_rubrics, icp_criteria, stage_rules and the sequence template, and writes segments via step 0 later. The migrations for these tables are in BP-05a, which runs after BP-04, and no prompt creates stage_rules at all. BP-05a also "creates" sources and evidence_claims again, although BP-03b already made them. And `people` is missing from BP-05a's list even though dedupe and GC-C5 use it.
   - **Change:**
     - Create agent_configs, icp_rubrics, icp_criteria and stage_rules in BP-04.
     - In BP-05a, change the migration list to segments, step0_inputs, accounts, account_status_history, criterion_checks, workspace_dnc and **people**. Describe sources and evidence_claims there as "extend if needed", not "create".
6. **agent_questions** (DATA_MODEL §3e).
   - **Problem:** The table is first used by BP-05a (DEDUPE.answer), then BP-08 (Agent asks), BP-09 ("Keep or redraft"), BP-11 ("Where is {name}?") and BP-12 (unknown time zone: "wait and ask"). No prompt creates it.
   - **Change:** Create it in BP-05a, or in BP-03a as agent platform, with expiry and a safe default that is never "send". Then make it a re-test in BP-08.
7. **events** (the append-only learning log).
   - **Problem:** BP-06 ("Wrong" writes a learning event), BP-08 (Skip reason), BP-17 and BP-18 all write events. BP-19 is the first prompt that owns the table.
   - **Change:** Create `events` in BP-06 with the LEARNING §1 columns: source, version, timestamp, append-only. BP-19 then builds the filters and stats on top.
8. **notifications_outbox.**
   - **Problem:** The outbox is used by:
     - BP-09 (WAITING.nudge "notification")
     - BP-15 (GC-J6 alert in 5 minutes, with a "product email until BP-23" workaround that names no sender)
     - BP-17 (prep digest and 2-hour alert, "through the notification outbox")
     - BP-19 (weekly email, "Suggest to {Owner}")
     - BP-21 (the digest shows the oldest proposal's age)

     It is created only in BP-23.
   - **Change:** Create a minimal outbox and the product-email delivery path in BP-09, sent through the BP-09b sender. BP-23 then adds digest scheduling and preferences. Remove the workaround from BP-15.
9. **suppression_global and is_suppressed().**
   - **Problem:** GC-D3 requires a suppression check before research (BP-05a), before drafting (BP-07) and at send (BP-12's canSend). BP-05a's GC-C5 test also uses "person is suppressed". All of this comes before BP-13. Under BR-10, a missing input is UNKNOWN, so canSend would block everything, or the builder would stub the check.
   - **Change:** Create suppression_global and is_suppressed() in BP-05a. Keep suppress(), the endpoints and the 48-hour job in BP-13, which re-tests GC-D3.
10. **Unsubscribe tokens, the hosted route and health flags before BP-12.**
    - **Problem:**
      - BP-07's drafts and BP-11's manual copy text must include the unsubscribe link.
      - BP-12's message builder takes List-Unsubscribe "from BP-13's token".
      - BP-12's canSend reads the domain and health flags that BP-13 creates.
      - BP-12's F-S4-19 test uses "complaint flag from BP-13".
    - **Change (one of the two):**
      - (a) Move the GC-D6 unsubscribe pieces (tokens, the one-button page, the RFC 8058 POST) into BP-11, and create the health_events table and domain flags in BP-12. Point BP-12's F-S4-19 test at a fixture flag, re-tested in BP-13.
      - (b) Swap BP-12 and BP-13.

      Option (a) is the smaller change.
11. **BP-09b tests features that do not exist yet.**
    - **Problem:**
      - The kill switch "turns on after restore", but the kill switch is built in BP-12.
      - The DB-101 drill uses "3 unsubscribes" and replays suppression, which BP-13 creates.
      - SEC-47 checks uptime "on the unsubscribe route", built in BP-13.
      - SEC-48 checks that "the mail provider revokes grants … sends pause", but the adapter comes in BP-11 and sends in BP-12.
    - **Change:** Keep BP-09b for environments, deploy, the sign-in email sender, backups and point-in-time restore, error tracking, the heartbeat watchdog and key rotation. Move the suppression-event log, restore-then-kill-switch, the unsubscribe uptime check and SEC-48 into a new **BP-13b "Ops for sending"** after BP-13. Re-home the DB-101 and SEC-47 rows to BP-13b in BUG_PREVENTION. Remove SEC-48's "Also BP-09b", because BP-09b runs before SEC-48's home, BP-11.
12. **proof_items and deals.**
    - **Problem:** BP-06's Why-you row and its anonymized-proof test need proof_items, which only BP-18 builds. BP-17's qualified outcome creates an opportunity and needs deals, which BP-18 also builds.
    - **Change:** Create proof_items in BP-06 (BP-18 adds the capture UI) and deals in BP-17.
13. **Make table creation explicit from BP-04 onwards.**
    - **Problem:** From BP-04 onwards, no prompt says "Migrations". Tables such as review_actions, owner_requests, approvals, bulk_batches, voice_profiles, sequences, message_bodies, mailboxes, sends, send_counters, replies and meetings are created only by implication.
    - **Change:** Add one `Migrations:` bullet to each first-use prompt, using the DATA_MODEL §10 map:
      - BP-07: voice_profiles, sequences, sequence_steps, message_bodies
      - BP-08: review_actions
      - BP-09: approvals, bulk_batches, owner_requests
      - BP-11: mailboxes, workspace_mailboxes, sending_domains, reply_checks, replies, reply_bodies
      - BP-12: sends, send_counters
      - BP-14: linkedin_actions
      - BP-15: reply_drafts
      - BP-16: meetings
      - BP-17: meeting_kits, meeting_outcomes
      - BP-19: lessons, lesson_decisions
      - BP-20: judge_reports
      - BP-23: dsr_requests
    - **Why:** Without this, BR-1 tests-first commits cannot name the tables, and the isolation generator may miss them.

### C. Contradictions
14. **Product email vs "no automatic send"** (CLAUDE.md "CRITICAL" and BUG_PREVENTION BR-6).
    - **Problem:** Both say the only automatic email is the reply-capture test. But the prompts send automatic emails to workspace users:
      - sign-in codes (BP-01b and BP-09b)
      - invites (BP-04 and BP-21)
      - connect links (BP-11)
      - alerts and digests (BP-15, BP-17, BP-23)
      - the weekly email (BP-19)
      - the export link (BP-23)

      A builder that obeys CLAUDE.md literally will refuse these or route them through approval. The reviewer agent will flag them.
    - **Change:** Amend both texts to say:

      > Prospect-facing email is never automatic. Transactional email to the workspace's own users (sign-in, invites, connect links, notifications, digests, exports) goes through one separate transactional sender that cannot address a person in `people`, enforced by lint and a test, like GC-J1.

      Add that lint and test to BP-09b, or wherever the transactional sender lands.
15. **Wrong person: global suppression or the workspace do-not-contact list?**
    - **Problem:** D101 and GC-J4 say "this workspace's do-not-contact list". GC-C4, DATA_MODEL §4 ("The contact is suppressed"), FEATURES F-S4-05 and F-S5-02, and BP-15's first acceptance test ("the contact is suppressed after 48 h") say suppression. suppress() is global. Wrongly suppressing a person globally also breaks D101's agency-isolation intent.
    - **Change:** Make GC-C4, DATA_MODEL §4 (Reply → wrong person), FEATURES F-S4-05 and F-S5-02, BP-13's scope and BP-15's acceptance test all say "added to this workspace's do-not-contact list (D101)".
16. **Contract roles vs PERMISSIONS** (BP-21's per-cell API test will contradict earlier locked tests).
    - **Mismatches between contract rows and PERMISSIONS:**

      | Prompt | Contract row | Contract says | PERMISSIONS says |
      |---|---|---|---|
      | BP-07 | DRAFT.ack | Owner, Admin | Admin only if delegated |
      | BP-11 | INBOX.manual | Owner, Admin | Manual-send fallback is Owner only |
      | BP-11 | INBOX.connect_link | Admin, Member | Owner and Admin; Member not allowed |
      | BP-03a, BP-05b, BP-06 | BULK.estimate.*, RESEARCH.more, PERSON.find_more, PERSON.region.set | Owner, Admin only | Member allowed to run research and set region |
      | BP-14 | LI.they_replied | Owner only | Owner, Admin and Member (own) may paste a reply |

    - **PERMISSIONS contradicts itself on Keep/Undo:** its matrix row gives the Admin "–", while its own item 5, GC-A10 and BP-19's LESSON.keep make it delegable.
    - **Change:** Fix the contract rows to match PERMISSIONS, and change the PERMISSIONS Keep/Undo cell for Admin to "delegable".
17. **BP-02 vs D111.**
    - **Problem:** BP-02 says "plain-language mode (F-S9-09, BP-29)" and leaves the "plain-language mode toggle (BP-29)" out of scope. D111 moved it to BP-04. BUILD_PLAN's BP-29 title still lists "plain-language mode".
    - **Change:** Point both to BP-04 and remove it from BP-29's title.
18. **BP-02's switcher contract vs its own Out list.**
    - **Problem:** The SHELL.switcher contract row says "Title, role badge and data switch". The scope puts multi-workspace switching behaviour out of scope (BP-21), so the inventory either fails or forces out-of-scope work.
    - **Change:** In BP-02, reduce the row to the component in the gallery: it shows the name, and one workspace means no control. Keep data switching in BP-21's SWITCH.ws.
19. **GC-E1 ">2%" vs FEATURES F-S4-11 "≥2%".**
    - **Problem:** The FEATURES test "simulated 1% and 2% bounce spikes … pause" fails at exactly 2% under GC-E1, and GUARDRAILS already settled on >2%.
    - **Change:** Update the F-S4-11 text and test to ">2% (rolling 7 days, ≥50 sends)".
20. **Footer content (GC-F1).**
    - **Problem:** GC-F1 requires the footer to include the privacy notice. BP-07's critical rule, its scope and F-S3-02 list only identity, address, opt-out line and unsubscribe link.
    - **Change:** Add "privacy notice link" to BP-07's critical rule and code rules, to F-S3-02, and to BP-11's manual-copy test.
21. **Out-of-date D109 text.**
    - **Problem:**
      - DATA_MODEL §4's email path says "proof comes from the Bcc capture copy".
      - BUG_PREVENTION BR-11 lists the "Bcc proof-of-send copy".
      - PERMISSIONS says "Authorize own mailbox (gmail.send)".

      D109 and GC-B6 use the Sent folder and read + send scopes. BP-12 reads DATA_MODEL §4.
    - **Change:** Replace these with "Sent folder by Message-ID via the mail adapter" and "read + send (D109)".
22. **AGENTS §8 "Open questions".**
    - **Problem:** It still lists Q1 (the stage window governs tier A), Q5 (no email-verification vendor), Q6 (pause after a stage switch?) and Q8 (the tip library). D104 resolved Q1 and Q6 the opposite way.
    - **Change:** Mark Q1 and Q6 "Resolved: D104" and Q5 and Q8 "Resolved: D# / TIPS.md".
    - **Why:** BP-05a and BP-09 tell the builder to read AGENTS.
23. **BP-31's "Compliance reviewer" role.**
    - **Problem:** The role is not in member_role (owner, admin, member, viewer), PERMISSIONS or the BP-01b permissions map.
    - **Change:** Add a D# and a PERMISSIONS row that define it, for example as an Admin or Member capability flag, not a new role. Otherwise BP-31 invents a role next to the Owner-only invariants.

### D. Coverage: FEATURES or GC tests weakened or dropped
24. **Sending (BP-11, BP-12).**
    - **Missing tests:**
      - F-S4-01: "manual send #11 on day 1 is blocked" (Mark sent counts toward the cap). Add it to BP-12.
      - F-S4-04: "carry-over from a full day reduces the next day's queue". BP-12 says only "no carry-over", which is GC-J5's unused-capacity rule. Add the queue-carry-over test to BP-12 and state both rules.
      - F-S4-15: "a forced API error shows 'failed — not sent'". BP-12 tests only crash → send_unknown. Add the test.
      - F-S4-10: "Pause stops queued sends within 1 min". BP-12 tests only the kill switch. Add the pause case.
      - F-S5-12: "a reply in Inbox or Spam **stops the account** within 5 minutes" and "setup shows capture healthy only after the first sync". BP-11 tests only "stored as a reply". Add both, and create the GC-C1 stop trigger in BP-11. BP-15 already says it re-uses BP-11's capture.
      - F-S4-09: "each gate has a passing and a blocked case". BP-11 has blocked cases only, and "other EU states blocked until researched" is missing. Add passing cases (Canada with CASL proof, UK company not sole trader) and the other-EU case.
25. **Research and approval (BP-05a, BP-06, BP-09).**
    - **Missing tests:**
      - F-S2-13: "a duplicate person cannot get a second first touch". BP-05a tests only merging. Add it, re-tested in BP-12.
      - F-S2-04: "the lineage panel lists every source and send". BP-06 has no lineage test. Add it with the sources now and the sends re-tested in BP-12.
      - F-S3-17: "summary always shown; total sends never exceed the cap". BP-09 lacks both. Add both.
      - GC-J1's own test ("forwarding broken; step 2 due; blocked with 'Replies not captured'"). BP-11 has only the provider out-of-sync case. Add the manual-path case.

### E. Interaction contracts that matter for safety
26. **Manual path controls with no contract row.**
    - **Problem:** The "Copy" button for manual sends, "Mark sent" on the manual path and the SCREENS_SPEC §2 step 7 "Replied" button appear in BP-11's scope and in GC-D7 / JOB-41. They have no contract row in BP-11, BP-12 or BP-13 (only MANUAL.check exists).
    - **Change:** Add MANUAL.copy (Owner; canSend-style checks; disabled while the check is unanswered), MANUAL.mark_sent (Owner; counts toward the cap; audit) and MANUAL.replied to BP-11 or BP-12, each with an acceptance test.
    - **Why:** These are the only send-adjacent controls without an e2e database proof.
27. **Tests-first step missing in BP-02 and BP-04.**
    - **Problem:** Both prompts start building at step 1, unlike every other prompt. BP-02 is where the control inventory and performance rungs switch on.
    - **Change:** Insert the standard step 1 ("Tests first … tag bp-02-tests-first" and the same for bp-04), then renumber.

### F. Size (prompt rule 8: about 8 steps and about 60 bug rows)
28. **BP-12** has 57 home rows plus 24 re-test rows (81). The prompt claims "about 51". Split it:
    - **BP-12a:** counters, ramp, reserve_and_send, canSend, outbox, worker, reconciliation
    - **BP-12b:** scheduler, message builder, pause and kill switch, confirmation, status strip

    Re-home the JOB-30…36 and EM-07…65 rows to BP-12b.
29. **BP-03a** has 57 plus 10 rows (67). Split it:
    - **BP-03a:** Trigger.dev, agent JWT, model client and registry, masking, Langfuse, agent_runs
    - **BP-03d** (runs before BP-03b): cost reservation, caps, meter UI, bulk estimate route, heartbeats
30. **BP-04** would have 9 steps once tests-first is added. It has 22 contract rows, 15 tests and about 8 subsystems. Split it:
    - **BP-04a:** wizard registry, approver and invite, join, data notice, company profile
    - **BP-04b:** stage and cycle and pace seeding, stage switch and editors, plain-language mode, agent card, Blockers
31. **BP-11** has 8 steps, 42 rows and 7 subsystems. Split it:
    - **BP-11a:** mail adapter, provider human task, inbox connect, Owner authorization, reply capture, voice from Sent
    - **BP-11b:** domain checks, legal identity, tracker, region, manual path and its controls (fix 26)

### G. Human tasks and spikes
32. **Human tasks.** Every account or key needs its own step with a click-by-click guide, and keys must never pass through chat:
    - **BP-00a:** The GitHub tag-protection, required-check and CODEOWNERS task is in the scope but in no step. Add it as step 8b.
    - **BP-03a:** Step 2 bundles two accounts (Anthropic and Trigger.dev). Split it into two steps. Add a step to install Docker Desktop, which the local Supabase CLI and self-hosted Langfuse both need and Alicia is non-technical.
    - **BP-03b:** Add a step for the Companies House API key and the GitHub token that the source rate limits need.
    - **BP-06:** Add a step for the email-verification vendor account and key.
    - **BP-09b:** Step 2 holds about 7 accounts. Make it one step per account. Add the domain and DNS step (SPF/DKIM for the sign-in sender) and say which domain is used.
    - **BP-31:**
      - Move the CASA assessment out of the build step into its own step.
      - Add separate steps for the payment processor test account, the SSO provider or Supabase SSO add-on, and the EU database project.
33. **BR-11 spikes missing in BP-12.**
    - **Problem:** BP-12 has no spike step for "the provider keeps our Message-ID and lets us find the message in Sent by Message-ID", although BR-11 lists this assumption. send_unknown reconciliation and threading (EM-60) both depend on it, and with a third-party provider (D109) it is unproven.
    - **Change:** Add a spike step with a written fallback before step 4. Do the same for the Cal.com and Calendly signature format in BP-16.

## Recommended fixes
- **More splits.** These prompts carry many subsystems in one session:
  - BP-00a: split into scaffold, ladder and lock, then a separate prompt for the control-inventory harness, CI supply chain and environment isolation.
  - BP-02: split into the shell, headers, lints, renderer and performance, then the components, gallery, undo, chart and Today.
  - BP-13: split into opt-out and suppression, then bounces and health.
  - BP-24, BP-25 and BP-26 each hold 7–10 features (BP-26 includes Outlook). Split each in two.
  - BP-31: split into compliance and SSO, then residency, the Google app and billing.
- **No bug rows in the later prompts.** BP-24 to BP-31 have 0 home and 0 re-test rows. Map at least the "Also" re-tests:
  - mail rows → BP-26 (Outlook)
  - EM-34 and EM-45 → BP-26 (reply flows)
  - SEC-31 and UI-67 → BP-29 bulk and export
  - AI-44 → BP-25 and BP-30
- **Ambiguities to pin down.** Each needs an exact value or a named source:
  - pre-seed floor "about 80 accounts" (BP-05b)
  - "about 750 per arm", "about 200 accounts or 10 opps" (BP-19)
  - holiday calendar source (BP-12, JOB-32)
  - definition of "working days" (BP-21)
  - fuzzy-match threshold for dedupe questions (BP-05a)
  - not-now window "30–45 days" (BP-26)
  - re-consent deadline (BP-31)
  - list of "cleared vendors" (BP-30)
  - the Follow table, which is not in DATA_MODEL (BP-25)
  - SCR-36 and SCR-41: these live only in history docs (IA.md); cite SCREENS_SPEC or PERMISSIONS instead (BP-22)
  - the tier for N ≥ 7 with a required criterion missing (BP-05a says "never A or B"; say C)
  - "Send again" on send_unknown versus the unique send_key: state that it re-queues the same sends row, with an Owner-only send_unknown→queued transition (BP-12, DATA_MODEL sends)
- **Ranking order.** AGENTS §9 says tier, then verified count, then freshness, then trigger. BP-05b and F-S2-16 omit tier. Align them.
- **Verdict labels and keys.** FEATURES F-S3-07 still says "Send / Fix / Skip / Later; keys A, E, X, S". UI_COPY and BP-08 use Approve / Edit / Skip / Later, and BP-08 uses keys A / E / S / L. Update FEATURES and SCREENS_SPEC §8 ("A / E / S").
- **Quarantine edges.**
  - BP-11 "Pick from Sent" for the voice profile: strip quoted prospect text, or route it through QX.
  - BP-13: say that bounce/DSN and spam-like-reply classification is code-only, or goes through QX.
- **Smaller coverage additions:**
  - F-X-07 "each draft links to its run" → BP-07
  - GC-F4 end to end ("excerpt not on page; draft cannot be queued") → BP-07
  - F-S1-08 "links to export/delete" re-test → BP-23
  - F-S9-09 "shortens labels and notes; copy review passes" → BP-04
  - LG-5 "P(worse) ≥0.9" → BP-19
  - GC-D3 re-test for the universe builder → BP-25
  - F-S2-20 "tier A never sends without Owner approval" → BP-09 re-test
- **Human-only tests.** F-X-03's "Today 5-second test 4/5" and F-X-01's "manual checklist" need people. Record a D# that runs them in the pre-demo design pass, so BP-02 is not blocked.
- **Contract rows with no acceptance test, by prompt.** Add a test for each, or drop the row if the control is not built:

  | Prompt | Contract rows without an acceptance test |
  |---|---|
  | BP-01b | SIGNIN.passkey, SIGNOUT |
  | BP-02 | CMP.toast.close, CMP.glance.action, SHELL.signout (duplicates BP-01b's SIGNOUT) |
  | BP-03a | SETTINGS.cost.cap, SETTINGS.cost.table, BULK.estimate.cancel |
  | BP-04 | SETTINGS.stage.cancel, HELP.agentcard, SETUP.join.voice_later, BLOCKER.action (resend limit) |
  | BP-05a | CRIT.override, DEDUPE.answer |
  | BP-06 | PERSON.email.verify, PERSON.region.set, PERSON.find_more, ACCT.lineage |
  | BP-07 | VOICE.dials, DRAFT.option, DRAFT.why |
  | BP-08 | TODAY.needs.cell, TODAY.ask.answer, DECK.later, SETTINGS.keys (remap), QUEUE.nudge.ok |
  | BP-09 | WAITING.nudge, OWNER.return, BULK.cancel |
  | BP-11 | INBOX.disconnect, VOICE.from_sent, HEALTH.share, TRACKER.item |
  | BP-12 | SEND.cap.lower, SEND.next.view, SEND.unknown.decide, SEND.resume.workspace |
  | BP-13 | SUPP.add, SUPP.import |
  | BP-14 | LI.mark_sent, LI.they_replied, LI.assist.enable, LI.cap.set |
  | BP-15 | REPLY.edit, REPLY.dont, REPLY.send_to_owner, REPLY.intent.change, REPLY.thread, ALERT.open, STRIP.optouts |
  | BP-16 | BOOK.link.save, BOOK.webhook.connect, BOOK.booked, BOOK.health.fix |
  | BP-17 | OUTCOME.paste, OUTCOME.noshow, PARTNER.terms.edit |
  | BP-18 | PIPE.filter.owner, PIPE.close, SLIP.action, PROOF.save |
  | BP-19 | LESSON.suggest, RULE.prompt.act, NORTH.settings, NORTH.table, LESSONS.tab |
  | BP-21 | WS.redaction (redaction off) |
  | BP-22 | SIGNOFF.revoke/.extend, REPORT.open |
  | BP-23 | DSR.log |

- **Controls in scope with no contract row:**

  | Prompt | Controls without a row |
  |---|---|
  | BP-01b | passkey registration setting |
  | BP-02 | user menu |
  | BP-08 | Today header stage chip "Seed · change" |
  | BP-11 | privacy-notice template |
  | BP-12 | kill switch at workspace and mailbox level (distinct from pause?) |
  | BP-14 | separate "Copy" and "Open profile" fallback buttons |
  | BP-17 | Meetings week calendar navigation |
  | BP-19 | weekly-email opt-out |
  | BP-22 | client founder connect link, "full app" link on the light Owner home |
  | BP-30 | "Recording on" setting |

- **Housekeeping:**
  - Add BP-00 to the BUILD_PLAN map, marked done; `bugs_for.py BP-00` currently errors.
  - Fix BP-12's "about 51 home rows" to 57.
  - Status lines cite M# where prompt rule 4 asks for a D#.
  - BUILD_PLAN's "Prompts: 37" excludes BP-00 (38 files).
  - Every split above changes BUILD_PLAN, `bugs_for.py` homes and the "Depends on" chain together; run `validate_context.py` after.

## What you verified
- **Files read in full.**
  - CLAUDE.md, BUILD_PLAN.md, BUG_PREVENTION §1–§3, _TEMPLATE.md and all 38 prompt files.
  - DATA_MODEL, GUARDRAILS_CODE, FEATURES, SCREENS_SPEC, PERMISSIONS and DECISIONS D100–D112.
  - Targeted sections of AGENTS (§0, §8, §9), LEARNING (LG-1…9), STAGE_PLAYBOOKS and UI_COPY.
  - .claude/skills/execute-build-prompt/SKILL.md and .claude/agents/reviewer.md.
- **Bug register.**
  - I ran `bugs_for.py` for every prompt: 472 rows. All homes are valid prompts, and there are no duplicate IDs.
  - Home plus re-test row counts per prompt:

    | Prompt | Home + re-test rows |
    |---|---|
    | BP-12 | 81 |
    | BP-03a | 67 |
    | BP-02 | 46 |
    | BP-11 | 42 |
    | BP-01a | 35 |
    | BP-00a | 35 |

    BP-10 and BP-17 to BP-31 have 0–4 home rows each.
- **Referenced files.** I grepped every path the prompts reference and checked it exists. Missing: `.claude/settings.json`, `.claude/hooks/*`, `docs/spec/EVALS.md`, `docs/content/TIPS.md`, `docs/OPS_COST.md`. Missing but created during the build (fine): `docs/ops/RUNBOOK.md` and the `tooling/*` files. Research files that are cited all exist, including INTERVIEW_GUIDE, MEETING_KIT_SPEC, ACCOUNT_SCORING and TECH_DESIGN.
- **Validator.** `validate_context.py` on this snapshot fails on the missing .gitignore and settings.json entries and on the missing tests/HANDOFF_TEST.md and tests/SKILL_TRIGGER_TESTS.md.
- **Tables.** I mapped every DATA_MODEL table to the prompts that mention it. Only BP-01a, BP-03a, BP-03b and BP-05a explicitly create tables; the findings are in section B.
- **Structure per prompt.** I tabulated steps, the tests-first step, acceptance count against the KPI count (all match), contract rows and the status line.
- **Role columns.** I cross-checked every contract row's roles against PERMISSIONS (fix 16).
- **Hard rules.** I traced each one through every prompt:

  | Rule | Finding |
  |---|---|
  | Owner-only approval | Holds in BP-09, BP-15, BP-21 and BP-22. Risk: BP-31's new role (fix 23) and the Keep/Undo delegation conflict (fix 16). |
  | No automatic send | Holds for prospects. Product email conflicts with the literal rule (fix 14). "Send again" on send_unknown is Owner-only (OK). Expired agent questions never default to send; the stage-switch "Keep" default follows D104. |
  | Caps | Enforced in BP-12 at mailbox and domain level. Gaps: the manual #11 test and the bulk summary within the cap (fixes 24, 25). |
  | Opt-outs | Survive deletion (BP-23), purge (BP-29) and restore (BP-09b/13). Gaps: is_suppressed() comes too late for research and drafting (fix 9); wrong-person scope (fix 15). |
  | No LinkedIn data | Database constraint, fetch block, extension never reads, champion graph and vendors filtered. No gaps found. |
  | Quarantine | Holds for pages, replies, transcripts and the founder site. Recommended: the voice-from-Sent and DSN edges. |
  | "Meets N of 10" | Code-computed, lint bans score columns, DOM scan in BP-05b. No prompt shows fit as a %. The %-with-range in BP-19 is for reply and meeting rates at n ≥ 100 (F-S7-03), not fit. |
  | Fresh-trigger rule | ≤30 days, 90 for regulation, used for tier A and bulk; the stage window only decides N. Consistent in GC-J3, BP-05a and BP-09; AGENTS §8 Q1 is out of date (fix 22). |
  | Stage switch | Approved text keeps running, plus one "Keep or redraft" question. Consistent in D104, AGENTS §6, BP-04 (Out) and BP-09; AGENTS §8 Q6 is out of date. |
  | Region (D108) | Unknown blocks and asks the Owner, in BP-06, BP-11 and BP-12. Consistent. |
  | Send outbox states | queued, sending, sent, failed_not_sent, send_unknown. Identical in DATA_MODEL, GC-B6 and BP-12; never retried automatically. |
  | Mail access (D109) | Read + send through one adapter in BP-11. Stale Bcc and gmail.send text remains in three docs (fix 21). |

- **Not verified.** I did not run any app code (none exists yet). I did not check external claims: the CVE numbers in BP-00a, vendor capabilities, and whether the Supabase passkeys feature is still in beta.
