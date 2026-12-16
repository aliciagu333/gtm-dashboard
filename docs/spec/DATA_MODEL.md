# Data model
> Purpose: Postgres (Supabase) schema, state machines, RLS and data-rights rules for slices S1–S9 · Load: warm · Updated: 2026-12-01 · Decision: D100
> Supersedes TECH_DESIGN §3. Sources: D79–D99, PERMISSIONS, SCREENS_SPEC, GUARDRAILS_CODE, AG-22, LEARNING. Enforcement layers: **C** constraint · **T** trigger · **R** RLS · **F** SECURITY DEFINER function (the only write path) · **App** code + test.


## 0. Browser-first amendments (D118, M79) — read first; these override later sections
- **Where it runs:** one PGlite (Postgres in WASM) database per founder in their browser (IndexedDB), in a worker with multi-tab leader election (ARCHITECTURE_V2_INTEGRITY §2). Tables, enums, constraints, triggers and state machines in this file stay as real Postgres objects.
- **Tenancy:** `workspace_id` stays on every table (constant in v1, needed for shared workspaces in BP-32). Row security (§6) is replaced by the one action wrapper's checks (BUG_PREVENTION §2b BR-3); §6 becomes the permission rules the wrapper enforces.
- **Secrets:** no Vault. The founder's Anthropic key lives in a separate local store, never in backups (SEC-52). Google access tokens live in memory only. `mailboxes.vault_secret_id`, `provider_grant_ref`, `inbound_token_hash` are dropped.
- **Jobs:** a local `jobs` table (kind, run_after, attempts, idempotency_key, status, last_error) run by the leader tab; replaces pg_cron/Trigger.dev. Heartbeats in `job_heartbeats`.
- **New tables:** `backups` (time, change_counter, device_id, checksum, verified_at, drive_file_id), `devices` (device_id, name, last_seen, holds_send_lock), `settings_local`, `diagnostics` (redacted error log), `reply_checks` reused for Gmail history checkpoints (history_id, checked_at) alongside the manual-path answers (a kind column). BP-03e creates mailboxes, sends, reply_checks, replies and reply_bodies; person/account/step links are nullable until BP-05a and BP-07 add them (D162).
- **Suppression:** per founder (one database); hashed records survive deletes and restores (restore re-applies opt-outs newer than the backup from the Gmail check log). The table keeps its §3d name `suppression_global`.
- **Pepper (D169):** no Vault, so `email_hash` / `domain_hash` use a per-founder random pepper created once and stored in the database, so backups and restores keep hashes matching; it is never rotated (D101).
- **Retention/erasure (§8):** applies to the local database and every Drive backup version (erasure rewrites or prunes backups containing the person).

## 1. Conventions
- **Tenant tables.** Every tenant table has `id uuid pk`, `workspace_id uuid not null` (first column of every composite index), `created_at` and `created_by` (null for agents). Agent-written rows carry `run_id not null` → `agent_runs`.
- **No scores.** No column holds a match %, fit score, probability or AI confidence. Fit is a count from a view. A CI lint fails on any `*score*`, `*confidence*` or `*probability*` column (App).
- **Bodies are separate.** Draft and reply bodies sit in their own tables, so hiding them from Viewers is a table-level RLS rule.
- **Emails and secrets.**
  - Emails are stored lower-cased, with `email_hash = hmac_sha256(email, pepper)`.
  - The pepper and OAuth tokens live in Supabase Vault, and no role can select them.
- **Agents obey RLS.** Trigger.dev jobs connect with a short-lived JWT (role `agent`, claim `workspace_id`), so RLS applies to agents too. Only the §5 functions bypass RLS.

## 2. Enums
| Enum | Values |
|---|---|
| member_role | owner, admin, member, viewer |
| seat_status | pending, active, removed |
| company_stage | pre_seed, seed, series_a_plus |
| account_status | universe, watch, queued, awaiting_owner, approved, in_sequence, replied, meeting, opportunity, won, lost, suppressed, parked |
| account_tier | A, B, C, D |
| criterion_state | met, not_met, unknown |
| evidence_strength (derived) | strong, some, none |
| channel | email, linkedin_connect_note, linkedin_message |
| step_status | draft, ready, approved, scheduled, preflight, sending, sent, failed_not_sent, send_unknown, cancelled, blocked, to_paste, pasted, marked_sent (send_unknown: D107) |
| reply_intent | meeting_request, interested, question_objection, referral, wrong_person, not_now, not_interested, unsubscribe, out_of_office, unsure |
| reply_status | captured, handled, needs_owner, waiting_owner, returned, approved, scheduled, sent, failed_not_sent, dont_reply |
| meeting_status | booked, rescheduled, cancelled, held, no_show, outcome_confirmed |
| deal_stage | discovery, qualified, evaluation, proposal, won, lost |
| ladder_rung | none, user_call, intro, artifact, design_partner, paid_pilot |
| ui_status (fixed words) | ready, needs_you, waiting, paused, stopped, stalled, done |
| source_kind | web_page, registry, filing, job_board, github, press, founder_input, crm_import |
| region | us, eu, uk, ca, other, unknown |
| suppression_reason | unsubscribe_link, reply_opt_out, not_interested, wrong_person, hard_bounce, complaint, dnc_manual, import |
| proof_permission | named, logo, anonymized, none |
| approval_method | single, bulk |
| send_kind | first_touch, follow_up, reply, manual_marked |
| actor_kind | user, agent, system, guest, support |

## 3. Tables
### 3a. Tenancy, roles, agency
| Table | Purpose; key columns | Constraints |
|---|---|---|
| workspaces | Sending company; product_profile, agency_id, agency_managed, current_stage, sales_cycle, weekly_goal (number of meetings, or commitments at pre-seed), regulated, booking_url, cost_cap_usd, paused_at, paused_reason (owner, health, kill; D450), viewer_redaction (default true), approver_choice (me / someone_else; BP-32 setup answer, D659), signoff_logged_at | C: agency_managed = (agency_id not null) |
| workspace_stage_history | Stage history; stage, started_at, ended_at, changed_by | T: a switch closes the old row; partial unique: one open row |
| memberships | Role per user; user_id (null while pending), invite_email, invite_token_hash, invite_expires_at (7 days, L), invite_sent_count, invite_last_sent_at (resend at most 3 a day, L), role, status, time_budget_min, notif_prefs, can_read_kits, data_notice_ack_at, agent_card_seen_at, last_used_at | C: partial unique (workspace_id) where role = owner and status ≠ removed. T: an Admin cannot change an owner row; hand-off only via transfer_owner() F |
| owner_delegations | Non-send actions granted to an Admin; grantee, action ∈ {keep_undo, proposals, unverified_ack} | C: the list cannot include send approval |
| owner_away | Away dates, or detected 3-day no-review | Read by the send gate |
| agencies, agency_members | Agency org; members hold Admin seats in clients | No client data |
| signoff_shares, signoff_decisions | Guest sign-off through a Drive file (BP-33, D660): signoff_shares = file id, guest_email, expires_at, revoked_at, created_by; signoff_decisions = item, verdict, notes (≤500 characters), recorded_by (guest / owner_on_behalf) | C: expires_at ≤ created_at + 30 days. No token or password columns. A decision counts only when Drive's lastModifyingUser is the guest |
| user_settings | Per user: li_notice_accepted_at, li_daily_cap (default 15), key remaps, plain_language (D111) | C: li_daily_cap 0–30 |
| legal_identity | Footer identity (created BP-07 for the footer, form in BP-11, D390); legal_entity, postal_address, privacy_url, retention_months (12), edgar_user_agent | The send gate needs all of them |

### 3b. Research and evidence
| Table | Purpose; key columns | Constraints |
|---|---|---|
| segments | Hypothesis tab; hypothesis, keep_kill_rule, kill_signal, state (active/keep/reframe/killed) | — |
| step0_inputs | Stage step 0; stage, payload, completed_at | T: no research batch without step 0 for the current stage |
| agent_configs | Stage config per workspace; stage, version, rubric_id, required[], windows, research_order, query_templates, budgets, contact_roles, skeletons, sequence_template, kit_template, decision_rules | C: unique (workspace_id, stage, version); evidence_claims, message_bodies and events carry config_version |
| icp_rubrics, icp_criteria | Versioned rubric per stage; position, label, required, freshness_days | C: position 1–10, unique per rubric |
| accounts | Company; domain_norm, registry_ids, segment_id, status, tier, owner_user_id, snoozed_until, snooze_signal (bool, D582), top_priority_reason (champion_move / referral, D580) + top_priority_at, counter_searches (int, the researcher's logged counter-evidence searches, D673), disqualifier | C: unique (workspace_id, domain_norm); idx (workspace_id, status, tier) |
| account_status_history | Every transition; from, to, reason, actor | Append-only |
| people | Contact; account_id, title, role_reason, role_tag (the contact finder's role, read by the buying-group view, D673), email, email_hash, email_status (unverified/valid/invalid/founder_confirmed; founder_confirmed counts as valid, D380), email_verified_via (published_source/gmail_history/founder), email_checked_at, email_confirmed_by, region, uk_sole_trader, casl_proof_claim_id, first_collected_at, linkedin_url, linkedin_url_origin | C: unique (workspace_id, email); linkedin_url needs origin ∈ {founder_entered, public_page_link}; trigram index on name |
| sources | Public page or founder input; url, publisher, kind, tier, published_at, fetched_at, content_hash, signal (news/hiring/funding/launch/docs/github, null for other pages; D161), injection_suspected (default false; such a source is kept out of every draft, D161). Snapshot columns (D159): host (registrable domain, lower-case, punycode), provenance (user / search / qx_followable / founder_input), outcome (ok / js_required / blocked / partial / not_found / unreadable) + outcome_reason, media_type, snapshot_text, size_bytes, lang, truncated, run_id | C: url not null; url !~* '(linkedin\.com|lnkd\.in)'; host not in (linkedin.com, lnkd.in); outcome = ok ⇒ snapshot_text and content_hash not null |
| evidence_claims | One sourced fact; subject (normalized company domain until accounts exist), field (QX field name, D161), claim_text, quote, source_id, stated_or_inferred, disconfirming, flagged_wrong_at. Check columns (D159): excerpt_found, quote_start, quote_end (offsets into the snapshot), dom_region (main / nav / footer / other / unknown), checked_at | C: source_id not null; quote not null; quote ≤14 words; excerpt_found true needs a source with outcome = ok; field in the QX field set for the source's kind (App, D161). T: excerpt_found is set only by the quote checker against the stored snapshot |
| criterion_checks | Criterion state per account; criterion_id, state, claim_id, source_date, checked_at, expires_at, override_by, override_note | C: state = unknown or claim_id not null. T: expires_at = source_date + freshness_days. Unique (account_id, criterion_id) |
| account_hypotheses | Card; sentence, why_them_claim, why_now_claim, why_you_proof, against_claim, against_none_found (bool), against_none_note (D583) | T: no awaiting_owner without a sourced Why them and Why now, and (BP-25) without against_claim or against_none_found; approve_*() re-check it |
| proof_items | Proof library; outcome_metric, quote, permission | App: drafts never name above the permission level |
| workspace_dnc | Founder's do-not-contact list; value_hash, kind (person/email/domain) | Opt-out rows cannot be deleted |
| account_follows | Follow (BP-25, D580); account_id, timing (now / digest) | C: unique per account |
| champion_moves | Champion graph (BP-25, D580); person_name, from domain, to domain, source_id (never LinkedIn), detected_by (import / bounce / page), status (new / confirmed / dismissed) | C: source_id not null. Personal data: in export and erase_person |
| source_limits | Free-source rate limits as settings (BP-25, D581); host key, per_minute, per_day | C: value ≤ published maximum |
| founder_imports | Founder evidence imports (BP-25, D580); kind (users / waitlist / wins / losses), file hash, row counts, imported_at | Rows land as sources with provenance founder_input; personal data covered by export and erase_person |

The view `account_fit` returns integers only:
- **met count:** state = met and expires_at > now
- **unknown count:** stale criteria count as unknown
- **required met**

### 3c. Drafting, approval, sending
| Table | Purpose; key columns | Constraints |
|---|---|---|
| voice_profiles | Voice per person; samples ref, dials | — |
| sequences | An account's whole plan; version, status, content_hash, skeleton_id, arm_prob, canary (the last three added by BP-19, D541) | C: one live sequence per account |
| sequence_steps | One touch; person_id, step_no, day_offset, channel, status, unusual_reasons, scheduled_for, sent_at, provider_message_id, idempotency_key | C: unique idempotency_key; idx (status, scheduled_for) |
| message_bodies | Text versions; step or reply_draft, subject, body, author, claim_ids, unverified_ack_by | T + App: footer present, word limit met, and no unacknowledged Unverified fact, or the step can't become `ready` |
| approvals | Owner approval; subject_type (sequence/reply), subject_id, subject_version, approver_id, method, bulk_batch_id, content_hash, rule_version, undone_at | T: approver = active Owner. C: a reply approval is always single, with no batch. C: unique (subject_type, subject_id, content_hash) among rows with undone_at null (D410). T: a content change voids the approval by setting undone_at (with a void reason), so a voided approval never matches can_send |
| bulk_batches | Approve-all summary; summary, held_back | Held back: new segment, edited by others, required criterion missing, compliance unknown |
| owner_requests | "Send to {Owner}"; prepared_by, status (waiting/returned/approved/withdrawn), owner_note, last_nudged_at | T: one nudge a day |
| review_actions | Approve/edit/reject/skip; reason_code, edit_diff, seconds, opened_evidence | Feeds the edit-rate nudge |
| mailboxes (global) | address, provider, authorized_by, vault_secret_id, daily_cap, clean_days, paused_reason, reply_capture_status, capture_test_last_ok_at, inbound_token_hash (unguessable per-mailbox inbound address, manual path), mail_provider, provider_grant_ref (Vault), sync_status, last_sync_at (D109) | C: daily_cap 0–30. T: cap ≤ min(30, 10 + 5·⌊clean_days/3⌋), never raised above the ramp. Unique address; BP-26 (D590) adds mail_provider (gmail / outlook) back to the browser-first table and makes sends provider-neutral (provider_message_id, provider_thread_id); paused_reason gains `disconnected` (Disconnect Outlook) |
| workspace_mailboxes | Link table | T: the mailbox's authorized_by = that workspace's Owner |
| sending_domains (global) | domain, spf/dkim/dmarc, plain reason per record, dkim_selector, signing_confirmed_at, checked_at (BP-11, D440), paused_at, halted_at, daily_cap (BP-12a, D450) | — |
| send_counters | Emails per mailbox and per domain per day (LinkedIn not counted); scope, scope_id, day, count | C: unique (scope, scope_id, day) |
| sends | The send outbox (D107, D108): every email out, including manual Mark sent; mailbox_id, domain_id, step or reply, kind, status (queued, sending, sent, failed_not_sent, send_unknown), send_key = approval content hash + step number, message_id (fixed at creation; also sent as `X-GTM-Id`, D595), provider_message_id and provider_thread_id (Gmail id/threadId or Graph id/conversationId; BP-26 renamed gmail_message_id and thread_id, D590), attempted_at, proof_source (sent_folder, bcc_copy, owner_confirmed, none) | C: unique send_key. Insert only via reserve_and_send() F; the Gmail call runs once per row, never retried automatically |
| reply_checks | Manual-path "Any replies?"; send_id, answer, answered_at. Also the mailbox checkpoint: kind gmail (history_id) or outlook (BP-26: delta_link per folder inbox / junkemail, D590) | T: every unsent step for that account stays blocked until it is answered |
| linkedin_actions | Log of copied / pasted / marked_sent | Assisted paste needs user_settings.li_notice_accepted_at; li_daily_cap 15 |
| health_events | Bounce and complaint rates; scope, metric, action (alert/pause/halt) | A pause resets the ramp |

### 3d. Replies, opt-outs, meetings
| Table | Purpose; key columns | Constraints |
|---|---|---|
| replies | Email or pasted LinkedIn reply; person_id, step_id, provider_message_id (BP-26; gmail_message_id kept in step by trigger), intent, intent_by, status, classify_run_ids[2] | T: an insert blocks all of the account's unsent steps; human intent → cancelled; out_of_office → blocked until return date + 2 days (7 if none). T: a re-label may add a suppression, never remove one |
| reply_bodies | Untrusted text | Read by the quarantine F and per RLS |
| reply_drafts | Suggested answer (body in message_bodies) | Single approval only |
| opt_out_events | person_id, source, received_at, confirm_due_at (+48h), confirmed_at, leftover_found | T: calls suppress() |
| suppression_global | email_hash unique, domain_hash, reason, first_seen_at | No workspace_id; no delete grant |
| unsubscribe_tokens | token_hash, person_id | Public endpoint F |
| meetings | account_id, people, starts_at, booking_source, external_id, status | C: unique (workspace_id, external_id) |
| meeting_kits | stage (nine MEETING_KIT_SPEC keys, D601), kit_version, content (claim refs) | Every fact cites a claim |
| meeting_outcomes | prefill, confirmed, confirmed_by, next_step, next_step_date, ladder_rung, close_reason, edit_history | C: confirmed needs a next step or a close reason. T: re-sync never overwrites confirmed fields |
| deals | account_id, stage, amount_est, close_date, close_date_changes, lost_reason, owner_user_id | Slip flags in a view |
| tasks | Dated follow-ups (BP-26, D590); kind (not_now / no_show_slots / ooo_delegate / referral / re_engage), account_id, person_id, due_at, status (open / done / dismissed / cancelled), source_ref, draft_id (D595) | C: unique (kind, source_ref) |
| track_items | Other-channel tracks in the setup tracker (BP-26, D590); workspace_id, track (warm_intros / events / group_chats / demo_slots), item_key, done_at, next_step | C: unique (workspace_id, track, item_key) |
| objections | Objection log (BP-27, D600); account_id, deal_id, text, source (meeting_outcome / winloss), confirmed_at | Read from BP-17 outcomes; no second capture |
| winloss_records | Win/loss call (BP-27, D600); deal_id, status (pending / answered / confirmed / skipped), five answers, due_at = decision + 30 days | T: skipped is set at the next open after day 30 |
| kit_questions | Ask the kit (BP-27, D600); kit_id, question, answer claim refs, run_id | C: every answer has a claim ref or is marked unanswerable |
| stage_pattern_flags | Stage-pattern tracker (BP-27, D600); pattern, deal ids, status (shown / acted / dismissed) | – |
| call_consents, meeting_recordings | Recording consent and files (BP-30, D631); consent = meeting, confirmed_at, script version; recording = meeting, kind (transcript / media), name, size, sha-256, stored_at, consent_id | C: a recording row needs a consent row for the same meeting. Raw text and media sit in private device files, never in a table or a backup; deleted with the meeting, erase_person(), the purge and workspace deletion |
| enrichment_runs | Paid enrichment runs (BP-30, D630); account, vendor, kind, estimate, cost reserved, status | C: unique (account, vendor, kind): no automatic re-run. No vendor is cleared, so production has no rows |
| rehearsal_sessions, rehearsal_turns | Practice with the AI buyer (BP-30, D632); kit version, speaker, text | Max 20 founder turns per session; erased with the account's person |
| saved_views | Saved filters (BP-29, D620); owner, name (1–60), kind (research / drafts), filters and sort as JSON checked against an allow-list | At most 50 per founder |

### 3e. Learning, runs, audit, rights
| Table | Purpose; key columns |
|---|---|
| events | Append-only learning log (created BP-06, D380); type (LEARNING §1 events + evidence_wrong), account_id, person_id, segment_id, stage, variant_id, prompt_version, config_version, actor_kind, actor_id, subject, payload, version, source, at | T: no UPDATE or DELETE except erase_person(), which sets a transaction-local flag and may only null person_id (§8) |
| lessons, lesson_decisions | statement, n, period, metric, verdict, is_judgment; Keep/Undo by the Owner or a delegate |
| stage_rules | Editable thresholds (created BP-04b); stage, key, value, is_judgment ("our estimate"), effective_from (BP-19: an edit applies from the next Monday, D543) |
| proposals | Improvement proposals (BP-28, D610); bucket, cycle, diff, evidence refs, status (proposed / approved / declined / canary / kept / rolled_back / expired), config_key, from_version, to_version, regression_run_id, decided_by | C: unique (bucket, cycle); T: one active canary per config_key; features and front/back-end buckets are never applied |
| config_changelog | Visible changelog (BP-28, D610); version, config_key, proposal or lesson id, reason, at | Append-only |
| judge_reports | judge, version, TPR, TNR, kappa |
| agent_runs | job_type, langfuse_trace_id not null, model, prompt_version, person_ids, tokens, cost_usd, status, error |
| cost_ledger | day, usd; discovery stops at 80% of the cap, research and drafting at 100%; triage, opt-outs and kits never stop |
| agent_questions | question, options, expires_at, safe_default (never send) |
| notifications_outbox | Created BP-09 (D410); type, channel (in_app/browser/email_self), recipient (always the signed-in founder, D116), payload (no bodies), read_at, sent_at |
| audit_log | at, actor_kind, actor_id, action, subject, rule_version, detail (no bodies), prev_hash, row_hash |
| dsr_requests | person ref, type (export/delete), logged_by, due_at (+30 days), done_at |
| notif_prefs | BP-23 (D560): membership, digest_time, tz (IANA, from the browser), also_email_me; one row per membership in v1 |
| erasure_log | BP-23 (D560): hashed identifier, requested_at, completed_at; append-only; mirrored in the device keep store and an add-only Drive file so every restore replays it (DB-98) |

## 4. State machines
A trigger rejects any transition not listed, and every move writes a history row.

**Who builds the Account guards (D169).** BP-05a builds the trigger, every transition below, the history rows and the guards it can read: gates, N, required criteria, step 0, suppression, the 90-day recontact rule, parked on a disqualifier. A transition whose guard reads a table not built yet is rejected until that prompt adds its guard with a test: BP-06 (sourced Why them + Why now, emails verified), BP-07 (sequence ready), BP-09 (Owner approval, Undo), BP-12b (first step sent), BP-15 (reply captured), BP-16 (meeting booked), BP-17 (outcome confirmed), BP-18 (close with a reason).

**Account**
| From → To | Guard |
|---|---|
| universe → watch | gates pass, N ≥ 5 |
| watch → queued | N ≥ 7, required criteria met, step 0 done |
| queued → awaiting_owner | sequence ready, sourced Why them + Why now, emails verified, stale criteria re-tiered |
| awaiting_owner → approved | Owner approval (single or bulk) |
| approved → awaiting_owner | Undo before the first send, edit or regenerate |
| approved → in_sequence | first step sent |
| in_sequence → replied | human reply captured |
| replied / in_sequence → meeting | meeting booked |
| meeting → opportunity | outcome confirmed as qualified |
| meeting → lost | outcome confirmed with a close reason and no qualification (BP-17, D520) |
| opportunity → won / lost | close confirmed with a reason |
| any → suppressed | no unsuppressed contact remains |
| any pre-send → parked | disqualifier found |
| lost or ended sequence → watch | new dated trigger ≥90 days later; never if suppressed |

**Sequence step**
- **Email path:** draft → ready (reviewer agent + code checks) → approved → scheduled (recipient work hours) → preflight (internal: the `canSend` check, ≤60 s; there is no cancellable hold, D84) → sending → sent, failed_not_sent, or send_unknown (timeout or 5xx: never retried automatically; proof comes from the Sent folder, found by Message-ID through the mail adapter (D109), or the Owner's decision; a manual resend reuses send_key and message_id, D108).
- **Edits after approval** void approval for all unsent steps (→ blocked); the Owner re-approves version n+1 (GC-A2), which moves those blocked steps → approved together with any ready ones (D410).
- **Before sent, a step can also move to:**
  - cancelled: reply, opt-out or bounce
  - ready: Undo before the first send (approved or scheduled → ready, account approved → awaiting_owner; D410)
  - blocked: pause, Owner away, open reply check, cap full or a failed gate. It returns to scheduled when cleared.
- **LinkedIn path:** approved → to_paste → pasted → marked_sent (human only). to_paste and pasted → cancelled or blocked for the same causes as email (GC-J2).

**Reply**
- unsubscribe or not_interested: captured → handled + suppressed
- everything else: captured → needs_owner (including unsure)
- prepared by an Admin or Member: needs_owner → waiting_owner → returned, or approved
- once approved: → scheduled → sent, or failed_not_sent
- if the Owner chooses not to answer: needs_owner → dont_reply
- wrong person: steps pause at capture. The contact is added to this workspace's do-not-contact list (workspace_dnc, not the global suppression, D101) when the ask-for-owner reply sends, or at 48h.

**Meeting**
- booked → rescheduled → held / no_show / cancelled
- held → outcome_confirmed (a next step with its date, or a close reason)
- Only confirmed outcomes create learning events.

## 5. Fixed rules → enforcement
| Rule | How |
|---|---|
| Only the Owner approves sends | Approvals insert only via approve_sequence() / approve_reply() / approve_bulk() F, each checking that auth.uid() is the active Owner; a T re-checks |
| Replies never bulk | C on approvals; approve_bulk() takes sequences only and skips held-back items |
| Admin/Member only send to the Owner | No approvals grant; owner_requests insert (Member: own) |
| Viewer read-only, bodies hidden | R: select only; no message_bodies (unless redaction is off), reply_bodies or agent_runs; counts via views; kits only with can_read_kits |
| Pending Owner or missing sign-off ⇒ no send | can_send(): Owner seat active; agency_managed ⇒ signoff_logged_at not null |
| Mailbox authorized by this Owner | T on workspace_mailboxes + can_send() |
| ≤30/day per mailbox, ramp from 10, per domain | reserve_and_send() locks the mailbox and domain counter rows and fails at either cap |
| Opt-outs suppress everywhere | suppress() F inserts the hash, cancels scheduled, preflight, to_paste and pasted steps in every workspace and audits; is_suppressed() is called at research, draft and send; a 48h job verifies, otherwise it pauses the workspace |
| ICP not a % | Three-state checks, integer view, lint |
| No LinkedIn-derived data | C on sources.url; linkedin_url is never evidence; CI: no request to linkedin.com |
| Every claim sourced | source_id not null; claim_ids checked; Unverified needs an acknowledgement |
| Every agent run traced | run_id not null; langfuse_trace_id not null |
| Private data stays in its workspace | R on every tenant table; cross-workspace functions return booleans or integers |

can_send() also checks:
- the approval is not undone, and its content_hash matches
- workspace, mailbox and domain are not paused or halted
- domain authentication passes
- the Owner is not away
- the legal identity is complete
- the email is valid
- the region gate passes (EU/UK notice, UK sole trader, Canada CASL proof)
- no reply has arrived since approval, and no reply check is open
- reply capture is healthy (GC-J1)

Order of checks (same as GUARDRAILS_CODE): kill switch → pauses → Owner seat and sign-off → Owner away → approval (content hash) → suppression → account stopped or new reply → open reply check → reply capture → legal identity and footer → email valid → region → domain authentication and health → cap → send window.

## 6. RLS per role
ws_role(ws) returns the caller's active role. R = read · W = insert/update · own = owner_user_id or created_by is the caller. No role has DELETE on tenant tables; erasure goes through F.

| Tables | Owner | Admin | Member | Viewer | Agent |
|---|---|---|---|---|---|
| workspaces, legal_identity | RW | RW (not viewer_redaction) | R | R basic | R |
| memberships | RW (Owner seat via F) | RW except owner rows | R | R | — |
| segments, rubrics, stage_rules | RW | RW | R | R | R |
| accounts, people, evidence, criterion_checks, hypotheses | RW | RW | R; W own + insert | R | RW |
| sequences, steps | RW | RW | R; W own | R status | W draft/ready |
| message_bodies, reply_drafts | RW | RW | RW own | — (unless the Owner turns redaction off) | RW |
| approvals, bulk_batches | F, R | R | R | — | — |
| owner_requests | R, return | W | W own | — | — |
| replies / reply_bodies | R / R | R / R | own / own | counts / — | quarantine F |
| opt_out_events, workspace_dnc | RW | RW | R, insert | — | suppress() |
| mailboxes, domains, counters, sends | R; pause, lower cap, authorize own | R; pause, lower cap | R status | — | F |
| meetings, deals, outcomes | RW | RW | R; W own | R agenda, stage, outcome | W prefill |
| meeting_kits | R | R | R | if can_read_kits | W |
| events, lessons | R; Keep/Undo | R; suggest; Keep/Undo if delegated | R; suggest | R lessons | insert |
| agent_runs, cost_ledger | R | R | R | — | insert |
| review_actions | R all | R own | R own | — | — |
| audit_log | R, export | R, export | — | — | T only |
| dsr_requests | RW | insert | — | — | — |

Sign-off guests have no database role and no database (D660): they write one Drive decisions file shared with their Google account, and the workspace's devices accept a decision only if Drive's lastModifyingUser is that guest, the share has not expired or been revoked, and the content passes the strict schema.

## 7. Audit log
- **Tamper-evident:** append-only (no UPDATE/DELETE grant) and hash-chained (`row_hash = sha256(prev_hash ‖ row)`), verified nightly.
- **Triggers write a row for:**
  - approvals and undo, bulk batches
  - sends and failures
  - LinkedIn copy, paste and mark-sent
  - suppressions and the 48h confirmations
  - reply checks
  - role and seat changes, delegations, Owner hand-off and support recovery
  - pause/resume and cap changes
  - sign-off links and decisions
  - stage switches, Keep/Undo
  - exports and data-subject requests
- **No bodies** are stored. The CSV export opens in Google Sheets.

## 8. Retention and erasure
| Case | Action | Survives |
|---|---|---|
| Opt-out | Suppressed in <1 min in every workspace; queued steps cancelled; 48h check | Suppression hash, reason and date, forever |
| Per-person erasure (≤30 days) | erase_person() deletes the person, claims, bodies, replies, kit mentions and run-log entries (via agent_runs.person_ids); nulls person_id in sends/events; audit rows are not rewritten (the chain hashes them): they hold only opaque ids and salted hashes, so deleting the person leaves an unlinkable id (D564); a fresh verified backup replaces every older Drive version holding the person | Suppression hash, erasure_log entry, counts |
| Workspace deletion | The on-device database, every Drive backup version, the lock file and the run log | Suppression hashes with reasons, the erasure log and the pepper, in the device keep store and Drive's add-only files (D561) |
| 12-month purge (Should) | Unengaged people and evidence older than retention_months; clock = first_collected_at, never reset | Suppression, audit |
| Hard bounce | Email invalid, sequence stopped | Hash (hard_bounce) |
| Audit log | Kept for the life of the workspace | — |

## 9. Multi-workspace and agency isolation
- **What stays per workspace:** data, voice, lessons, rubrics, the DNC list and proof.
- **What crosses workspaces:** only the opt-out hash and the mailbox/domain counters, through functions that return booleans or integers.
- **Agency users** are Admin members of each client workspace. The agencies table holds no client data.
- **Cross-client view:** agency_attention() F returns per-workspace counts (approvals waiting, replies, meetings) for workspaces the caller belongs to. It never returns content (F-S8-16).
- **Isolation test:** as a user of workspace X, every tenant table returns zero rows from workspace Y (F-S8-03).

## 10. Feature → table map (all 108 Must features)
- **S1:**
  - 01: auth.users, memberships
  - 02: memberships (pending Owner)
  - 04: workspaces.product_profile, sources
  - 05: workspace_stage_history, icp_rubrics, stage_rules
  - 06: accounts, evidence_claims, sequences, agent_runs
  - 08: memberships.data_notice_ack_at
  - 10: memberships.time_budget_min
  - 13: workspaces.sales_cycle, stage_rules
- **S2:**
  - 01: segments, events
  - 02, 03: accounts, account_fit
  - 04: account_hypotheses, evidence_claims, sends (lineage)
  - 05: people
  - 06, 07: evidence_claims, sources, events
  - 09: people.email_status
  - 11: sources
  - 13: unique domain and email, trigram index
  - 16: icp_criteria, criterion_checks
  - 18: step0_inputs
  - 20: accounts.tier
  - 22: account_hypotheses, proof_items
- **S3:**
  - 01: voice_profiles
  - 02, 03, 04: message_bodies, evidence_claims
  - 06, 08, 10: sequence_steps, replies, meetings, send_counters
  - 09: message_bodies, approvals (voided)
  - 11: owner_requests
  - 13a, 14: review_actions, agent_runs
  - 15: sequence_steps.unusual_reasons, review_actions.opened_evidence
  - 17: bulk_batches, approvals
  - 18: approvals.undone_at, review_actions
  - 19: icp_criteria.required, proof_items, workspaces.regulated
- **S4:**
  - 01: sends (manual_marked), reply_checks
  - 02: mailboxes, Vault
  - 03, 15: sequence_steps, sends
  - 04, 19: mailboxes, sending_domains, send_counters, health_events
  - 05, 06: opt_out_events, suppression_global, workspace_dnc
  - 07: sending_domains
  - 08: legal_identity
  - 09: people.region, uk_sole_trader, casl_proof_claim_id
  - 10: workspaces.paused_at, mailboxes.paused_reason
  - 11: health_events
  - 12, 18: linkedin_actions, user_settings
  - 13: sequences, sequence_steps
  - 16: people.email_status, suppression_global
- **S5:**
  - 01: replies, agent_runs
  - 02, 13: reply_drafts, approvals
  - 03: notifications_outbox
  - 04: workspaces.booking_url
  - 10: meetings
  - 12: mailboxes.reply_capture_status
- **S6:**
  - 01, 04: meeting_kits
  - 03: meeting_kits, notifications_outbox
  - 06: meeting_outcomes, events
  - 07, 08: deals, stage_rules
  - 14: meeting_outcomes.ladder_rung
  - 15: proof_items
- **S7:**
  - 01: events
  - 02, 05, 12: lessons, lesson_decisions, events
  - 03, 09: views over events
  - 10: judge_reports
  - 11: stage_rules
- **S8:**
  - 01: memberships, owner_delegations
  - 02: memberships
  - 03, 16: RLS, agency_attention()
  - 04: agencies, memberships
  - 05, 18: can_read_kits, viewer_redaction
  - 06: audit_log
  - 07a: accounts.owner_user_id
  - 10: events per workspace
  - 13: signoff_shares, signoff_decisions
  - 15a: owner_away
  - 17: owner_requests
- **S9:**
  - 02: cost_ledger, workspaces.cost_cap_usd
  - 03: evidence strength view
  - 04: notif_prefs, notifications_outbox
  - 05: dsr_requests, erase_person()
- **Cross-cutting:**
  - X-04: audit_log, undone_at
  - X-07: agent_runs
  - X-09: reply_bodies, and sources via the quarantine F
- **No data needs** (UI, copy or CI only): F-S1-07, F-S1-11, F-S3-07 (key remaps in user_settings at most), F-X-01, F-X-02, F-X-03, F-X-05, F-X-10, F-X-11, F-X-12, F-X-13.

## 11. Open questions
1. **Domain cap:** is it 30 per domain, or 30 per authorized mailbox? Recommend 30 per domain until decided.
2. **LinkedIn profile URL:** copy-and-open needs it, but AG-22 says nothing is stored. Recommend storing only URLs the founder entered or that are linked from a company page, never used as evidence. Needs a decision ID.
3. **Langfuse:** the hosted version would move prospect data out of the workspace. Recommend self-hosting it, or masking bodies and emails.
4. **Pepper rotation:** one global pepper enables cross-workspace suppression, but it cannot rotate without the raw emails. Accept that?
5. **Agency dedupe across clients** (AG-22, F) conflicts with isolation. Recommend opt-outs only.
6. **One mailbox shared across workspaces with different Owners:** recommend forbidding it.
7. **Wrong-person suppression scope:** the person only, or the domain too?
8. **Audit rows after erasure:** pseudonymize (recommended), or keep the email as proof?

## 12. Decisions on open questions (D101)
1. **Domain cap:** 30 a day per sending domain, across all its mailboxes (until beta data says otherwise).
2. **LinkedIn profile URL:** stored only if the founder entered it or it is linked from the company's own site. Never fetched from LinkedIn and never used as evidence.
3. **Langfuse:** mask bodies and emails in traces; self-host by P8.
4. **Pepper:** one global pepper in Vault (browser-first: in the database, D169, with a copy kept beside the suppression hashes, D561); it is accepted that it cannot rotate.
5. **Agency dedupe:** opt-outs only cross clients.
6. **Shared mailbox across workspaces with different Owners:** forbidden.
7. **Wrong person:** that person is added to this workspace's do-not-contact list (not the whole domain).
8. **Audit rows after erasure:** audit holds only opaque ids and salted hashes, so erasure never rewrites it (D564).
9. **Email verification:** vendor chosen in P4c; until then, unverified = blocked.
