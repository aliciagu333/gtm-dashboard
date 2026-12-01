# BP-11a: Mail adapter, inbox connection, Owner authorization, reply capture and stop, voice from Sent
Serves: R9, R23, R24, R36 | Decisions: D66, D79, D101, D107, D108, D109, D112, D113, D115, D116 | Phase: P6 | Depends on: BP-10 (passing in docs/BUILD_LOG.md)
Recommended effort: high
Status: approved (M72), amended by the close-out review (D115) (rules: docs/BUILD_PLAN.md "Prompt rules")

<critical>
- All mail access goes through one mail adapter with exactly two scopes, read and send; nothing else in the code talks to the mail provider or Gmail (D109, EM-25). The provider is Unipile, with Nylas as the fallback (D113, docs/spec/TOOL_CHOICES.md).
- Only the workspace Owner can authorize the sending mailbox (GC-A8); tokens and grants live in Vault and never appear in logs, traces, responses or chat.
- A reply stops the account: any captured human reply cancels that account's unsent steps within 5 minutes (F-S5-12, GC-C1). Capture that is unhealthy blocks every unsent step (GC-J1); the send gate that also checks it is BP-12a.
</critical>

<context>
Read docs/INDEX.md and CLAUDE.md "Build references" and "Definition of done", then:
- docs/design/SCREENS_SPEC.md §2 Setup steps 6 (Inbox) and 7 (Replies), §1 item 2 Blockers
- docs/spec/TOOL_CHOICES.md (mail provider row); docs/DECISIONS.md D109 (read + send), D113 (tool choices), D116 (transactional sender for product email)
- docs/spec/DATA_MODEL.md §3c (mailboxes, workspace_mailboxes, sending_domains, reply_checks), §3d (replies, reply_bodies)
- docs/spec/GUARDRAILS_CODE.md GC-A8, GC-J1, GC-C1; docs/design/PERMISSIONS.md Sending rows
Feature IDs covered: F-S4-02, F-S5-12. Guardrail IDs enforced: GC-A8, GC-J1.
</context>

<bug_guards>
Run `python3 scripts/bugs_for.py BP-11a`. Every printed row becomes a test, committed and tagged before the code. Key rows that shape the design:
- EM-25, EM-26, SEC-19, DB-84: the connect flow uses state and PKCE, checks the granted scopes equal read + send, and refuses partial grants with a plain message.
- DB-90, DB-91, SEC-08, DB-76: grants and tokens only in Vault, never in plain columns, logs or responses; a restore plan for Vault secrets.
- EM-20, EM-21, EM-22, EM-23, EM-27, EM-28, DB-93, SEC-48, EM-68: a revoked, expired or admin-blocked grant turns the mailbox BAD, pauses its sends and tells the Owner in plain words; refresh is single-flight; provider outages and delays turn capture BAD instead of silently letting steps go.
- EM-06: domain-policy errors are permanent, not retried.
- EM-31, EM-32, EM-33, EM-34, SEC-17: capture health from provider sync plus a daily inbox and Spam read; on the forwarding path an unguessable per-mailbox inbound address, verified forwarding, sender and header checks, and routing that can never put a reply in another workspace.
- EM-62: the adapter keeps our own Message-ID on every send and can find it again in the Sent folder (used by BP-12a).
</bug_guards>

<objective>
Any founder can connect the inbox they already use in one click, and from that moment every reply — even one in Spam — is caught and stops that account's emails.
</objective>

<scope>
In:
- Migrations: mailboxes, workspace_mailboxes, sending_domains, reply_checks, replies, reply_bodies (DATA_MODEL §3c, §3d) with row security, isolation tests and a backfill note (DB-102).
- Mail adapter (F-S4-02): connect, read (Inbox, Spam, Sent), send, grant status, webhooks plus a polling fallback; a deterministic fake provider for tests; scope list fixed at read + send; self-host mode using the founder's own Google project.
- Inbox step: "Connect your inbox" for Google Workspace and personal Gmail through the provider (Owner); Owner and Admin see "Send {Owner} a one-click connect link" with Waiting / Connected, sent through the transactional sender (D116); the pending Owner gets that link too. "Copy and send yourself" is offered here and built in BP-11b.
- Owner-only mailbox authorization (GC-A8): a mailbox connected by anyone else is stored but marked "can't send for this workspace".
- Voice from the Sent folder: once connected, the founder can pick 3–5 sent emails for the BP-07 voice profile instead of pasting.
- Reply capture (F-S5-12): connected inbox → automatic capture from Inbox and Spam, matched by thread and sender, stored as replies for BP-15; any human reply cancels the account's unsent steps within 5 minutes (database trigger plus a sweep job); forwarding path for founders on the manual path → per-mailbox inbound address, forwarding walkthrough and a "Check now" test email to the founder's own address.
- Capture health (GC-J1): GOOD only after the first full sync; BAD when the provider reports out of sync or no inbox read in 24 h; status on Settings → Sending; "No replies seen in 3 days" only alerts.
Out (do NOT do): manual send path, unsubscribe, domain checks, legal identity, tracker, region (BP-11b); send gate and sending (BP-12a/BP-12b); reply triage and cards (BP-15); Outlook (BP-26).
Be ambitious inside the scope: an admin-blocked Workspace, a password change mid-week, a personal Gmail with no custom domain, forwarding turned off by an admin, a provider outage during setup.
</scope>

<steps>
1. Tests first: every acceptance test (with `@spec:` tags), contract row (with state drivers) and `bugs_for.py BP-11a` row as failing tests; commit and tag `bp-11a-tests-first`. → Gate: all fail for the right reason.
2. **Human task (Alicia):** create the Unipile account (click-by-click guide in the prompt run; keys into the host's secret settings, never chat). Claude Code then reads Unipile's current terms and data-processing pages and confirms in BUILD_LOG that (a) sales outreach from the user's own mailbox is allowed and (b) how long message bodies are stored; if either fails, switch to Nylas (D113) and record a D# (type: resolution). → Gate: staging connects a test inbox; both answers logged with links.
3. Mail adapter, scopes, grant status, webhooks and polling, Message-ID kept on send. → Gate: scope lint and grant-revocation tests pass.
4. Inbox step, connect link, Owner-only authorization. → Gate: GC-A8 test passes.
5. Reply capture from Inbox and Spam, stop trigger and sweep, forwarding path with test email. → Gate: F-S5-12 and GC-J1 tests pass.
6. Voice from Sent; accessibility. → Gate: design checks pass.
</steps>

## Interaction contract (UI prompts only; rail BR-2)
<interaction_contract>
| Contract ID | Control | Roles that see it | Given | When | Then screen | Then data + audit | Error / empty / forbidden |
|---|---|---|---|---|---|---|---|
| INBOX.connect | "Connect your inbox" | Owner | Inbox step | Presses it, completes the provider's consent | "Connected: {address}"; next step | Mailbox row authorized_by = Owner; grant in Vault; audit row | Partial scopes: "We need read and send to stop on replies"; admin-blocked: plain message with what to ask the admin |
| INBOX.connect_link | "Send {Owner} a one-click connect link" | Owner, Admin | Owner not connected (or Owner seat pending) | Presses it | Waiting; Resend after 24 h | Link token; product email through the transactional sender; audit row | Resend limit: wait time shown; Member/Viewer: hidden |
| INBOX.disconnect | "Disconnect" | Owner | Connected | Confirms | Disconnected; sends pause with the reason | Grant revoked; audit row | Admin: hidden |
| CAPTURE.check | "Check now" | Owner, Admin | Forwarding path set | Presses it | Test email result: "Received" or what to fix | capture_test_last_ok_at; audit row | Not received in 30 min: steps to fix |
| VOICE.from_sent | "Pick from Sent" | Each sender with a connected inbox | Settings → Voice | Picks 3–5 emails | Samples listed | Samples stored | No inbox: hidden |
</interaction_contract>

## Acceptance tests
<acceptance_tests>
- Given the code base When the scope lint runs Then only the mail adapter requests mail scopes and the list is exactly read + send; no drafts-API call exists; a log scan finds no tokens (F-S4-02, EM-25).
- Given a mailbox connected by an Admin Then it is marked "can't send for this workspace" and the send-eligibility function returns false; only the Owner's own connection is eligible (GC-A8).
- Given a contact's reply delivered to Spam When capture runs Then it is stored as a reply within 5 minutes (F-S5-12).
- Given an account with 2 unsent steps When a human reply is captured Then both steps are cancelled within 5 minutes with the reason "They replied" (F-S5-12, GC-C1).
- Given a newly connected inbox Then capture shows "Checking…" and turns GOOD only after the first full sync (F-S5-12).
- Given the provider reports the mailbox out of sync, or no inbox read in 24 h Then capture is BAD and every unsent step is blocked; "No replies seen in 3 days" only alerts (GC-J1).
- Given the forwarding path and no successful "Check now" in the last 24 h Then capture is BAD and every unsent step on that path is blocked (GC-J1).
- Given a revoked or admin-blocked grant Then the mailbox turns BAD, its sends pause and the Owner sees what happened in plain words (EM-22, EM-23, SEC-48).
- Given a connect callback with a wrong state or partial scopes Then nothing is connected (SEC-19, DB-84).
- Given an inbound message on the forwarding path addressed to workspace X's capture address Then it can never be stored in workspace Y (EM-34).
- Given a send through the adapter with our Message-ID Then the same Message-ID is found in the Sent folder by the adapter's lookup (EM-62).
</acceptance_tests>

## Checks to run
<checks>
Paste each command AND its output as evidence (verification ladder, rail BR-4):
- pnpm verify:full (writes .verify/result.json for the current code)
- git diff bp-11a-tests-first -- tests/ supabase/tests tooling/rail-fixtures (expect no changes)
- python3 scripts/bugs_for.py BP-11a --check
- python3 scripts/validate_context.py
</checks>

<kpis>
- Acceptance tests passed: 11/11 — pasted output.
- Bug-register rows for BP-11a (home + also) with a passing test: 100% — `bugs_for.py BP-11a --check`.
- Controls without a proven contract test (control inventory, every role): 0.
</kpis>

<design_checks>
UI work only: tokens.css values only; UI_COPY checklist passes; axe shows 0 violations; keyboard path works; 320 px reflow works.
</design_checks>

<on_failure>
Run the Resolution Loop (docs/STANDARDS.md §6): 3 different approaches, then a fallback that still meets the requirement; record it as a D# (type: resolution). Never edit a locked test or a rail; if one is wrong, stop and record a D# for Alicia. A prompt is never half-passed.
</on_failure>

<when_done>
0. Tests first (rail BR-1): name the bp-11a-tests-first tag in BUILD_LOG.
1. Reviewer agent checks against this prompt. 2. Append to docs/BUILD_LOG.md. 3. Update docs/STATUS.md. 4. git commit.
</when_done>

Take your time. Quality matters more than speed. Do not skip validation steps.
