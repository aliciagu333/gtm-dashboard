# BP-26: Sending and reply extras: Outlook, other channels, bulk region, proposed slots, not-now, out-of-office delegate, no-show, referral, re-engagement
Serves: R3, R21, R22, R24, R36 | Decisions: D84, D101, D108, D109, D110, D115, D118, D590–D594, lean mode (D595) | Phase: P6b | Depends on: BP-25 (passing)
Recommended effort: high (Outlook send path, region gate and re-contact gates are Tier 1). Mixed tiers.
Status: approved; rewritten lean 2026-12-07 (D595). Rare cases in docs/HARDENING_BACKLOG.md (section BP-26).

Feature IDs covered: F-S4-01 (Should: Outlook), F-S4-14, F-S4-17, F-S5-04 (Should: proposed slots), F-S5-05, F-S5-06, F-S5-07, F-S5-08, F-S5-11.

<objective>
Founders on Outlook, founders who sell through events and intros, and agencies get the same safe flow, and every reply type has a sensible next step that respects the prospect.

</objective>

## Tier 1 rules this touches (verbatim)
- Every new path goes through the same send gate, caps (at most 30 emails a day per mailbox and per domain, ramp from 10), suppression and Owner approval as email; nothing here sends without approval. Only the workspace Owner approves sends; replies are never bulk.
- Re-contact happens only on a new dated signal and never to a suppressed person (GC-C5). Opt-outs are immediate everywhere.
- Outlook requests exactly `Mail.Send` and `Mail.Read` (plus sign-in basics MSAL adds); never `Mail.ReadWrite`, drafts or settings (EM-25). Tokens live in memory only, never stored or backed up.
- The region gate is one function: bulk region edit uses the same action as the single edit, never a second path; the AI never guesses a region (D108); a change adding a required notice to a person with unsent approved steps blocks those steps until the Owner re-approves (GC-A2).
- No second send path; no automatic sends; no LinkedIn-derived data; untrusted text only via the quarantined extractor.
- v1 has one founder per workspace (D118): every control is the Owner's; keep Admin/Member/Viewer rules in the permissions map so BP-32 only switches them on.

## Must work
1. Migrations (D590), each with constraints and an upgrade fixture: `tasks` (kind not_now / no_show_slots / ooo_delegate / referral / re_engage, account_id, person_id, due_at, status, source_ref; unique (kind, source_ref) so a re-run never doubles a task); `track_items`; `mailboxes.mail_provider` (gmail default / outlook); provider-neutral `sends.provider_message_id` / `provider_thread_id` replacing `gmail_message_id` / `thread_id` (every reader updated); `reply_checks` kind `outlook` carrying Graph's delta link. DATA_MODEL §3c/§3d match.
2. Outlook through one mail adapter interface (extract it from BP-03e's Gmail adapter if needed, one contract suite over both fakes): MSAL.js, authorization code with PKCE, popup, authority `common`, token in memory, Mail.Send + Mail.Read. Outlook sends MIME through `sendMail` and every send carries our `X-GTM-Id` (Graph accepts only `x-` headers); proof of send and the pre-send duplicate check scan recent Sent Items for it (proof_source sent_folder). Replies come from Inbox and Junk Email by delta query; an expired delta link triggers a full scan since the last good check (EM-73). No app-closed Reply watcher on Outlook in v1: the app says so, and the fresh check before every send (EM-69) stays mandatory. A tenant that blocks apps gives a plain message and the manual path.
3. CSP and allowlists (D591): the tests-first commit amends the SEC-50 allowlist test, `CONNECT_SRC` and `tooling/checks/site.mjs` by exactly `https://login.microsoftonline.com` and `https://graph.microsoft.com` (no wildcard), reason recorded in the D#; the scope lint lets only the Outlook adapter call them; the SEC-50 e2e (XSS payload, CSP report count 0) passes on the production build with MSAL loaded, including Trusted Types. MSAL is a new pinned dependency (release-age and allowlist rules, CC-07, D127).
4. **Human task (Alicia), parallel, never blocking merge:** register a free Microsoft Entra app (write the click-by-click guide into docs/build-log/BP-26.md; say whether publisher verification is needed for work accounts). Everything is built and tested against the Outlook fake; only the live spike (header and Message-ID survive, Sent Items shows the message within 2 minutes) waits on her, tracked in a `needs-alicia` issue with one plain sentence. If Microsoft asks for a card or payment, stop that step and ask (R37). If the spike fails, the fallback (match by recipient, subject, sent time) is a D#.
4b. "Disconnect Outlook": mailbox paused, queued sends blocked, audit row; back to the inbox step.
5. Other channels in the setup tracker (warm intros, events, group chats, demo slots): own checklist and next step in `track_items`.
6. Bulk "Set region": same action and gate as the single edit; suppressed people are skipped and named; result equals the same number of single edits.
7. Two proposed slots in meeting-request drafts, picked from the founder's own calendar, shown in the prospect's confirmed time zone (DST-safe, inside work hours; unknown zone shows founder's zone with "their zone unknown"); a changed body voids any approval.
8. Not-now: a task with a 30–45 day window (default 30); re-contact only on a new dated signal, once per window. Out-of-office: BP-15 pauses; this adds the delegate as a suggestion only, created after the Owner confirms, suppression checked. No-show: a task plus a draft offering 2 new slots within 48 hours, for approval, within 1 hour of the missed start while the app is open, otherwise at next open before any send (JOB-44); re-run makes no second task. Referral: thank, ask permission, referred person becomes a top-priority account the same day (`top_priority_reason = referral`); a suppressed referral is refused with the reason. Re-engagement: closed-lost or finished sequences, new dated signal only, at least 90 days, never if suppressed; the 30–45 day and 90-day checks are separate and both must pass.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-26` (prints only this prompt's rows). Tier 1 rows each become a test, committed before the code; Tier 2 rows are a reviewer checklist, not tests (D197).
</bug_guards>

<acceptance_tests>
Tier 1 (tests first, hash in docs/build-log/BP-26.md):
- Outlook connects with Mail.Send + Mail.Read only, token in memory only, and passes the same send, capture, health, duplicate-send and expired-checkpoint tests as Gmail against the Outlook fake (including fault injection).
- CSP and CI allowlist contain exactly the two Microsoft hosts, no wildcard; SEC-50 e2e passes with MSAL.
- Bulk region over 20 rows with a suppressed person skips and names them and equals 20 single edits; added notices block unsent approved steps.
- A proposed-slots edit that changes the draft body voids any approval; an out-of-office delegate is suggested, never created without the Owner's confirmation.
- "Disconnect Outlook" pauses the mailbox, blocks queued sends and writes an audit row (INBOX.outlook.off).
- Not-now re-contact is blocked inside the window without a new dated signal; closed-lost re-enters only with a dated signal at least 90 days on, never if suppressed; a suppressed referral or delegate creates nothing.

Tier 2 (with the code; no tag, no per-control e2e):
- Each other channel has its checklist and next step.
- Slots appear in the prospect's zone across a DST change and say so when the zone is unknown (the body-change approval void is Tier 1 above).
- Out-of-office pauses to the return date and suggests the delegate; a missed meeting makes one task and a draft with 2 slots; a referral tops Accounts the same day.
Extend the founder-journey e2e only where a step is added (referral or not-now reply handling).
</acceptance_tests>

## Registry note
Controls here (INBOX.outlook, REGION.bulk, NOTNOW, REENGAGE, REFERRAL, OOO, SLOTS) touch sending or compliance, so they stay Tier 1 with a registry row and @ctl e2e; only TRACK.channel and NOSHOW display bits may be registered Tier 2 (D# from D595–D599).

## Out of scope
Automatic sends; an Outlook reply watcher; a second send path; extreme cases in HARDENING_BACKLOG (admin-approval tenants beyond the plain message, not-now then funding a week later, no-show found at 3 am, and similar).

<checks>
`python3 scripts/bugs_for.py BP-26` prints only this prompt's rows. Outlook re-runs every BP-03e to BP-13 mail row against the fake. `pnpm verify:fast` while building, `pnpm verify:full` once before the PR, CI runs the 3-browser e2e. Record log, D#, issues in docs/build-log/BP-26.md. Resolve failures yourself (docs/STANDARDS.md §6), never weaken a safety rule.
</checks>

<on_failure>
Resolve it yourself with docs/STANDARDS.md §6 (3 approaches, then a fallback that still meets the requirement) and record a D# from your block. Never weaken a safety rule (GUARDRAILS_CODE) or remove a check. If a test or rail is wrong against the specs, fix it with evidence and record why (D140).
</on_failure>
