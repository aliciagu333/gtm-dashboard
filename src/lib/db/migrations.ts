/**
 * Forward-only, numbered migrations (DATA_MODEL §0, §3a, §7). Each migration is run
 * once by the leader tab inside one transaction (except `ALTER TYPE ... ADD VALUE`,
 * which must run alone — DB-71). The runner stores a checksum per version so an
 * already-applied migration can never be edited in place (CC-24).
 *
 * v1 keeps only the core tables every feature needs: workspaces, memberships, the
 * append-only hash-chained audit log, app_meta (the backup change counter),
 * settings_local and diagnostics. Product tables arrive in their own prompts.
 */

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** ALTER TYPE ... ADD VALUE and the like must run outside a transaction (DB-71). */
  outsideTransaction?: boolean;
}

/** The highest version number across a set of migrations. */
export function maxVersion(migrations: Migration[]): number {
  return migrations.reduce((m, x) => Math.max(m, x.version), 0);
}

const CORE_V1 = `
-- Tenancy (DATA_MODEL §3a). v1 has one workspace and one Owner.
create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  user_id uuid,
  role text not null check (role in ('owner','admin','member','viewer')),
  status text not null default 'active' check (status in ('pending','active','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- At most one active Owner per workspace (DATA_MODEL §3a).
create unique index memberships_one_owner
  on memberships (workspace_id) where role = 'owner' and status <> 'removed';

create table settings_local (
  name text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Redacted diagnostics log (no bodies, no secrets) — SEC-44/GC-G4.
create table diagnostics (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  correlation_id text,
  code text not null,
  context jsonb not null default '{}'::jsonb
);

-- app_meta holds the monotonically rising change counter used by backups (DB-110).
create table app_meta (
  name text primary key,
  value text not null
);
insert into app_meta (name, value) values ('change_counter', '0');

-- Idempotency keys make every write exactly-once across a leader handover (DB-108).
create table idempotency_keys (
  id text primary key,
  applied_at timestamptz not null default now()
);

-- Append-only hash-chained audit log (DATA_MODEL §7, GC-I1, DB-40). The per-workspace
-- head carries a gapless seq and the last row hash; verification recomputes the chain.
create table audit_heads (
  ws text primary key,
  seq bigint not null,
  head_hash text not null
);
create table audit_log (
  ws text not null,
  seq bigint not null,
  at timestamptz not null default now(),
  actor_kind text not null,
  actor_id text,
  action text not null,
  subject text,
  detail jsonb not null default '{}'::jsonb,
  prev_hash text not null,
  row_hash text not null,
  primary key (ws, seq)
);

-- The one canonical string for a row, shared by append and verify so they never drift.
-- The instant is hashed as an absolute epoch (not ::text, whose rendering depends on the
-- session TimeZone) so a laptop time-zone change never makes verify_chain report a false
-- fork on an untampered chain (ARCHITECTURE_V2_INTEGRITY §8).
create function _audit_canonical(
  p_ws text, p_seq bigint, p_actor_kind text, p_actor_id text,
  p_action text, p_subject text, p_detail jsonb, p_at timestamptz
) returns text language sql immutable as $fn$
  select p_ws || '|' || p_seq::text || '|' || coalesce(p_actor_kind,'') || '|' ||
         coalesce(p_actor_id,'') || '|' || coalesce(p_action,'') || '|' ||
         coalesce(p_subject,'') || '|' || coalesce(p_detail::text,'{}') || '|' ||
         extract(epoch from p_at)::text
$fn$;

-- Append one row to a workspace's chain. A per-workspace advisory lock plus FOR UPDATE
-- on the head serialises appends so the chain can never fork (DB-40, SEC-36). The seq is
-- a gapless counter from audit_heads, never a sequence, so a rollback leaves no gap (DB-41).
create function audit_append(
  p_ws text, p_actor_kind text, p_actor_id text, p_action text, p_subject text, p_detail jsonb
) returns table(seq bigint, row_hash text) language plpgsql security definer as $fn$
declare
  v_prev text;
  v_seq bigint;
  v_at timestamptz := now();
  v_hash text;
begin
  perform pg_advisory_xact_lock(hashtext('audit:' || p_ws));
  select h.seq, h.head_hash into v_seq, v_prev from audit_heads h where h.ws = p_ws for update;
  if not found then
    insert into audit_heads (ws, seq, head_hash) values (p_ws, 0, '');
    v_seq := 0; v_prev := '';
  end if;
  v_seq := v_seq + 1;
  v_hash := encode(sha256(convert_to(
    v_prev || '|' || _audit_canonical(p_ws, v_seq, p_actor_kind, p_actor_id, p_action, p_subject, p_detail, v_at),
    'UTF8')), 'hex');
  insert into audit_log (ws, seq, at, actor_kind, actor_id, action, subject, detail, prev_hash, row_hash)
    values (p_ws, v_seq, v_at, p_actor_kind, p_actor_id, p_action, p_subject, coalesce(p_detail, '{}'::jsonb), v_prev, v_hash);
  update audit_heads set seq = v_seq, head_hash = v_hash where ws = p_ws;
  return query select v_seq, v_hash;
end
$fn$;

-- Recompute a workspace's chain and check the head pointer. False on any break.
create function verify_chain(p_ws text) returns boolean language plpgsql stable as $fn$
declare
  r record;
  v_prev text := '';
  v_calc text;
  v_last text := '';
  v_lastseq bigint := 0;
  v_head_seq bigint;
  v_head_hash text;
begin
  for r in select * from audit_log where ws = p_ws order by seq loop
    if r.prev_hash <> v_prev then return false; end if;
    v_calc := encode(sha256(convert_to(
      v_prev || '|' || _audit_canonical(r.ws, r.seq, r.actor_kind, r.actor_id, r.action, r.subject, r.detail, r.at),
      'UTF8')), 'hex');
    if r.row_hash <> v_calc then return false; end if;
    v_prev := r.row_hash;
    v_last := r.row_hash;
    v_lastseq := r.seq;
  end loop;
  select seq, head_hash into v_head_seq, v_head_hash from audit_heads where ws = p_ws;
  if found and (v_head_seq <> v_lastseq or v_head_hash <> v_last) then return false; end if;
  return true;
end
$fn$;

-- audit_log / audit_heads are append-only: reject UPDATE and DELETE (DB-25). audit_heads
-- is updated only inside audit_append (SECURITY DEFINER), so only direct DELETE is blocked.
create function _reject_mutation() returns trigger language plpgsql as $fn$
begin
  raise exception 'append-only: % on % is not allowed', tg_op, tg_table_name using errcode = 'check_violation';
end
$fn$;
create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function _reject_mutation();
create trigger audit_heads_no_delete before delete on audit_heads
  for each row execute function _reject_mutation();

-- updated_at is set in a BEFORE trigger (no extra UPDATE, no recursion — DB-44).
create function _set_updated_at() returns trigger language plpgsql as $fn$
begin
  new.updated_at := now();
  return new;
end
$fn$;
create trigger workspaces_touch before update on workspaces for each row execute function _set_updated_at();
create trigger memberships_touch before update on memberships for each row execute function _set_updated_at();
create trigger settings_local_touch before update on settings_local for each row execute function _set_updated_at();

-- Exactly one audit row per change to existing data (DB-44). The generic trigger records
-- UPDATE and DELETE — mutations to data already saved, where tamper-evidence matters; row
-- creation (INSERT) is a domain event each feature records explicitly via audit_append
-- where the audit log calls for it (DATA_MODEL §7). The ws column name is a trigger
-- argument; tables with no workspace use the 'local' chain.
create function _audit_change() returns trigger language plpgsql as $fn$
declare
  v_row jsonb;
  v_ws text;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'DELETE' then v_row := to_jsonb(old); else v_row := to_jsonb(new); end if;
  v_ws := coalesce(v_row ->> tg_argv[0], 'local');
  perform audit_append(v_ws, 'system', null, tg_op || ' ' || tg_table_name, coalesce(v_row ->> 'id', v_row ->> 'name', ''), '{}'::jsonb);
  return null;
end
$fn$;
create trigger workspaces_audit after update or delete on workspaces for each row execute function _audit_change('id');
create trigger memberships_audit after update or delete on memberships for each row execute function _audit_change('workspace_id');
create trigger settings_local_audit after update or delete on settings_local for each row execute function _audit_change('__local__');
`;

// v2 (BP-01b): backup catalogue and device registry (DATA_MODEL §0). No secret-named columns
// and every instant is timestamptz (GC-G4/DB-60). These tables are infra bookkeeping: writes
// go through writeInfra (no founder change-counter bump). Adding tables is non-destructive and
// upgrades a v1 database cleanly (DB-102).
const BACKUPS_DEVICES_V2 = `
create table backups (
  backup_id text primary key,
  change_counter bigint not null,
  device_id text not null,
  parent_backup_id text,
  checksum text not null,
  schema_version integer not null default 0,
  drive_file_id text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index backups_counter on backups (change_counter desc, created_at desc);
create index backups_verified on backups (verified_at) where verified_at is not null;

create table devices (
  device_id text primary key,
  name text not null,
  last_seen timestamptz not null default now(),
  holds_send_lock boolean not null default false
);
`;

// v3 (BP-03a): the local run log (F-X-07, AI-68, DB-92). One row per model run an agent makes.
// Person data is stored only hashed in person_ids; free text is masked in input_masked/
// output_masked; request_id is NOT NULL so every run is attributable. No secret-named column
// (the AI key lives in its own store, never here — SEC-52), and every instant is timestamptz.
const RUN_LOG_V3 = `
create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  job_type text not null,
  trace_id text not null,
  model text not null,
  prompt_version text not null,
  config_version text,
  person_ids jsonb not null default '[]'::jsonb,
  input_masked text,
  output_masked text,
  usage jsonb not null default '{}'::jsonb,
  cost_usd numeric not null default 0,
  request_id text not null,
  status text not null,
  outcome text,
  stop_details jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_runs_ws on agent_runs (workspace_id, created_at desc);

-- An output (a draft, a captured fact, …) links back to the run that produced it (F-X-07).
create table agent_outputs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  run_id uuid not null references agent_runs(id) on delete restrict,
  kind text not null,
  created_at timestamptz not null default now()
);
create index agent_outputs_run on agent_outputs (run_id);

create trigger agent_runs_touch before update on agent_runs for each row execute function _set_updated_at();
`;

// v4 (BP-03a): the local job queue (JOB-01/02/04/06/08/17/39/44/45, AI-66/67). Leader-tab runs
// jobs; the idempotency_key is a deterministic hash of kind+workspace+payload (never random) so
// retries dedupe. schema_version lets an old tab refuse a job from a newer app. Heartbeats let a
// stuck job be reaped. All instants are timestamptz; no secret-named column.
const JOBS_V4 = `
create table jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  schema_version integer not null default 1,
  idempotency_key text not null,
  run_after timestamptz not null,
  status text not null default 'queued'
    check (status in ('queued','running','done','retrying','paused','stuck','skipped')),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  last_error text,
  watermark timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);
create index jobs_due on jobs (run_after) where status in ('queued','retrying');

create table job_heartbeats (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  at timestamptz not null default now(),
  note text
);
create index job_heartbeats_job on job_heartbeats (job_id, at desc);

create trigger jobs_touch before update on jobs for each row execute function _set_updated_at();
`;

// v5 (BP-03a): agent questions to the founder (AGENTS §3.13). A question has a safe default that
// is applied on expiry; the default is NEVER a send (enforced in code before insert). No
// secret-named column; all instants timestamptz.
const AGENT_QUESTIONS_V5 = `
create table agent_questions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  safe_default text not null,
  expires_at timestamptz not null,
  unlocks text,
  status text not null default 'open' check (status in ('open','answered','expired')),
  answer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_questions_open on agent_questions (workspace_id, status) where status = 'open';

create trigger agent_questions_touch before update on agent_questions for each row execute function _set_updated_at();
`;

// v6 (BP-03d): the founder's own AI spending — a daily cap per workspace, a cost ledger with
// reservation and settlement (AI-21/22), bulk runs and batch items matched by an opaque
// custom_id that carries workspace_id (AI-28/29), verified batch shapes (AI-29 dry run) and
// scheduled-job heartbeats for the health line (JOB-43). Money is numeric (never float);
// `day` is the founder-local calendar day (a date, not an instant); every instant is
// timestamptz (DB-60); no secret-named column (GC-G4).
const COST_LEDGER_V6 = `
alter table workspaces add column cost_cap_usd numeric(10,2) not null default 3 check (cost_cap_usd > 0);
alter table workspaces add column spend_paused_day date;

create table bulk_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null,
  requested_count integer not null check (requested_count >= 0),
  accepted_count integer not null check (accepted_count >= 0 and accepted_count <= requested_count),
  estimate_usd numeric(14,6) not null check (estimate_usd >= 0),
  first_run boolean not null,
  capped_reason text,
  status text not null default 'started' check (status in ('started','done','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bulk_runs_ws on bulk_runs (workspace_id, created_at desc);

create table cost_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  day date not null,
  job_kind text not null check (job_kind in ('discovery','research','drafting','triage','optout','meeting_kit')),
  run_id uuid references agent_runs(id) on delete restrict,
  bulk_run_id uuid references bulk_runs(id) on delete restrict,
  status text not null default 'reserved' check (status in ('reserved','settled','released')),
  reserved_usd numeric(14,6) not null check (reserved_usd >= 0),
  settled_usd numeric(14,6) check (settled_usd >= 0),
  price_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cost_ledger_day on cost_ledger (workspace_id, day);

create table batch_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  custom_id text not null unique check (custom_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  bulk_run_id uuid references bulk_runs(id) on delete restrict,
  ledger_id uuid references cost_ledger(id) on delete restrict,
  account_ref text not null,
  provider_batch_id text,
  status text not null default 'pending'
    check (status in ('pending','succeeded','requeued','flagged')),
  result_text text,
  error text,
  submitted_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index batch_items_pending on batch_items (workspace_id, submitted_at) where status = 'pending';

create table batch_shapes (
  workspace_id uuid not null references workspaces(id) on delete restrict,
  shape_key text not null,
  verified_at timestamptz not null,
  primary key (workspace_id, shape_key)
);

create table scheduled_heartbeats (
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null,
  period_ms bigint not null check (period_ms > 0),
  last_beat_at timestamptz not null,
  alerted_at timestamptz,
  primary key (workspace_id, kind)
);

create trigger bulk_runs_touch before update on bulk_runs for each row execute function _set_updated_at();
create trigger cost_ledger_touch before update on cost_ledger for each row execute function _set_updated_at();
create trigger batch_items_touch before update on batch_items for each row execute function _set_updated_at();
`;

// v7 (BP-03e, D162): the mail tables. No earlier prompt creates them. DATA_MODEL §3c/§3d with the
// §0 browser-first amendments: no vault/provider/inbound columns (Google tokens live in memory
// only); person/account/step links stay nullable until BP-05a and BP-07 add those tables.
// `sends` is the outbox (GC-B6): one row per email, Message-ID fixed at creation, unique
// send_key, a state machine enforced by a trigger, never retried automatically. A human reply
// stops every unsent send on its thread or to its sender at once (trigger; BP-07 extends it to
// sequence_steps). Reply text is untrusted and kept apart in reply_bodies (read only through
// the BP-03c quarantine). All instants timestamptz; no secret-named column.
const MAIL_V7 = `
create table mailboxes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  address text not null,
  scopes_granted text[] not null default '{}',
  capture_status text not null default 'checking' check (capture_status in ('checking','healthy','bad')),
  capture_reason text,
  last_check_ok_at timestamptz,
  first_full_check_at timestamptz,
  last_check_error text,
  backoff_until timestamptz,
  backoff_ms integer,
  paused_reason text check (paused_reason in ('needs_sign_in','admin_blocked','scope_missing')),
  watcher_last_run_at timestamptz,
  daily_cap integer not null default 10 check (daily_cap between 0 and 30),
  clean_days integer not null default 0 check (clean_days >= 0),
  connected_at timestamptz not null default now(),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index mailboxes_address on mailboxes (workspace_id, lower(address));

create table sends (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  mailbox_id uuid not null references mailboxes(id) on delete restrict,
  person_id uuid,
  account_id uuid,
  step_id uuid,
  kind text not null check (kind in ('first_touch','follow_up','reply','manual_marked')),
  status text not null default 'queued'
    check (status in ('queued','sending','sent','failed_not_sent','send_unknown','cancelled')),
  send_key text not null,
  message_id text not null unique,
  gmail_message_id text,
  thread_id text,
  in_reply_to text,
  recipient text not null,
  session_id text,
  attempted_at timestamptz,
  sent_at timestamptz,
  proof_source text check (proof_source in ('sent_folder','bcc_copy','owner_confirmed','none')),
  failure_reason text,
  cancel_reason text,
  reconcile_attempts integer not null default 0,
  last_reconcile_at timestamptz,
  needs_owner boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, send_key)
);
create index sends_status on sends (workspace_id, status);
create index sends_thread on sends (workspace_id, thread_id);
create index sends_recipient on sends (workspace_id, lower(recipient));

-- The outbox state machine (DATA_MODEL §4, GC-B6). message_id and send_key never change.
create function _sends_guard() returns trigger language plpgsql as $fn$
begin
  if new.message_id is distinct from old.message_id then
    raise exception 'sends: message_id is fixed at creation';
  end if;
  if new.send_key is distinct from old.send_key then
    raise exception 'sends: send_key is fixed at creation';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'queued' and new.status in ('sending','sent','cancelled','failed_not_sent'))
    or (old.status = 'sending' and new.status in ('sent','failed_not_sent','send_unknown','queued'))
    or (old.status = 'send_unknown' and new.status in ('sent','queued'))
  ) then
    raise exception 'sends: transition % -> % not allowed', old.status, new.status;
  end if;
  new.updated_at := now();
  return new;
end
$fn$;
create trigger sends_guard before update on sends for each row execute function _sends_guard();

-- Test sends' content until BP-07/BP-12b bring message_bodies (bodies sit apart, DATA_MODEL §1).
create table send_contents (
  send_id uuid primary key references sends(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete restrict,
  subject text not null,
  body_text text not null,
  created_at timestamptz not null default now()
);

-- One table, two kinds (DATA_MODEL §0): the Gmail history checkpoint, and the manual-path
-- "Any replies?" answer BP-11 uses.
create table reply_checks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null check (kind in ('gmail','manual')),
  mailbox_id uuid references mailboxes(id) on delete cascade,
  history_id text,
  checked_at timestamptz,
  send_id uuid references sends(id) on delete set null,
  answer text,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'gmail' or mailbox_id is not null)
);
create unique index reply_checks_gmail on reply_checks (mailbox_id) where kind = 'gmail';

create table replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  mailbox_id uuid references mailboxes(id) on delete restrict,
  person_id uuid,
  account_id uuid,
  step_id uuid,
  send_id uuid references sends(id) on delete set null,
  gmail_message_id text not null,
  thread_id text not null,
  from_address text not null,
  received_at timestamptz not null,
  folder text not null default 'inbox' check (folder in ('inbox','spam','other')),
  is_auto_reply boolean not null default false,
  auto_reason text,
  source text not null default 'gmail_check' check (source in ('gmail_check','full_search','watcher','manual')),
  intent text check (intent in ('meeting_request','interested','question_objection','referral','wrong_person',
    'not_now','not_interested','unsubscribe','out_of_office','unsure')),
  status text not null default 'captured' check (status in ('captured','handled','needs_owner','waiting_owner',
    'returned','approved','scheduled','sent','failed_not_sent','dont_reply')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, gmail_message_id)
);
create index replies_thread on replies (workspace_id, thread_id);

-- Untrusted reply text (DATA_MODEL §3d): read only through the BP-03c quarantine.
create table reply_bodies (
  reply_id uuid primary key references replies(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete restrict,
  subject text,
  body_text text not null default '',
  created_at timestamptz not null default now()
);

-- A human reply stops every unsent send on its thread or to its sender at once (F-S5-12, D162).
create function _replies_stop_sends() returns trigger language plpgsql as $fn$
begin
  if not new.is_auto_reply then
    update sends set status = 'cancelled', cancel_reason = 'reply'
     where workspace_id = new.workspace_id
       and status = 'queued'
       and ((thread_id is not null and thread_id = new.thread_id)
            or lower(recipient) = lower(new.from_address));
  end if;
  return new;
end
$fn$;
create trigger replies_stop_sends after insert on replies for each row execute function _replies_stop_sends();

create trigger mailboxes_touch before update on mailboxes for each row execute function _set_updated_at();
create trigger reply_checks_touch before update on reply_checks for each row execute function _set_updated_at();
create trigger replies_touch before update on replies for each row execute function _set_updated_at();
`;

// v8 (BP-03b, DATA_MODEL §3b, D158, D159): research sources and evidence claims.
// A source is one fetched page (or founder input) with its snapshot; a claim is one fact tied to
// a source by FK (AI-39) and to a quote that the quote checker found in that stored snapshot
// (GC-F4, WEB-32). LinkedIn can never be a source (GC-G1): both the URL and the registrable host
// are checked here, whatever the code does. A readable source must carry its snapshot and hash.
// The snapshot is frozen once stored, so a claim is always re-checked against the same text.
// BP-03c appends sources.signal, sources.injection_suspected and evidence_claims.field (D161).
const SOURCES_EVIDENCE_V8 = `
create table sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  url text not null check (url ~* '^https?://' and url !~* '(linkedin\\.com|lnkd\\.in)'),
  host text not null check (host <> '' and host not in ('linkedin.com', 'lnkd.in') and host !~* '(^|\\.)(linkedin\\.com|lnkd\\.in)$'),
  publisher text,
  kind text not null default 'web_page',
  tier text,
  published_at timestamptz,
  provenance text not null check (provenance in ('user', 'search', 'qx_followable', 'founder_input')),
  outcome text not null check (outcome in ('ok', 'js_required', 'blocked', 'partial', 'not_found', 'unreadable')),
  outcome_reason text,
  media_type text,
  snapshot_text text,
  content_hash text,
  size_bytes integer check (size_bytes is null or size_bytes >= 0),
  lang text,
  truncated boolean not null default false,
  run_id uuid references agent_runs(id) on delete restrict,
  fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (outcome <> 'ok' or (snapshot_text is not null and content_hash is not null)),
  check (outcome = 'ok' or outcome_reason is not null)
);
create index sources_ws_url on sources (workspace_id, url, fetched_at desc);

create function _sources_snapshot_frozen() returns trigger language plpgsql as $fn$
begin
  if new.url is distinct from old.url or new.host is distinct from old.host
     or new.snapshot_text is distinct from old.snapshot_text or new.content_hash is distinct from old.content_hash
     or new.outcome is distinct from old.outcome or new.fetched_at is distinct from old.fetched_at then
    raise exception 'a source snapshot is never changed after it is stored (WEB-32)';
  end if;
  return new;
end $fn$;
create trigger sources_snapshot_frozen before update on sources for each row execute function _sources_snapshot_frozen();

create table evidence_claims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  subject text not null,
  claim_text text not null,
  quote text not null check (btrim(quote) <> '' and coalesce(array_length(regexp_split_to_array(btrim(quote), '\\s+'), 1), 0) <= 14),
  source_id uuid not null references sources(id) on delete restrict,
  stated_or_inferred text not null check (stated_or_inferred in ('stated', 'inferred')),
  disconfirming boolean not null default false,
  flagged_wrong_at timestamptz,
  excerpt_found boolean not null default false,
  quote_start integer,
  quote_end integer,
  dom_region text check (dom_region is null or dom_region in ('main', 'nav', 'footer', 'other', 'unknown')),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  check (not excerpt_found or (quote_start is not null and quote_end is not null and quote_end > quote_start and checked_at is not null))
);
create index evidence_claims_source on evidence_claims (source_id);
create index evidence_claims_subject on evidence_claims (workspace_id, subject);

-- excerpt_found = true only for a source whose outcome is ok, in the same workspace (GC-F4).
create function _evidence_claims_check() returns trigger language plpgsql as $fn$
declare s record;
begin
  select outcome, workspace_id into s from sources where id = new.source_id;
  if s.workspace_id is distinct from new.workspace_id then
    raise exception 'a claim must cite a source of its own workspace';
  end if;
  if new.excerpt_found and s.outcome <> 'ok' then
    raise exception 'excerpt_found needs a source that was read (outcome ok), GC-F4';
  end if;
  return new;
end $fn$;
create trigger evidence_claims_check before insert or update on evidence_claims for each row execute function _evidence_claims_check();
`;

// v9 (BP-04a, D167): setup step 2's confirmed "what you sell" and the data-use notice
// acknowledgement (DATA_MODEL §3a). product_profile holds product, customer, value, the
// offering kind (product / services; BP-04b's plain-language default reads
// product_profile->>'offering_kind', D111), the source (a URL or the founder's own text), a
// revision number and confirmed_at (null while it is a draft). A confirmed profile must have
// all three answers; a source URL is never LinkedIn (no LinkedIn-derived data). Backfill
// (DB-102): the workspace BP-01a created keeps null in both columns, which means "not done",
// so setup resumes at the notice; nothing is guessed.
const SETUP_PROFILE_V9 = `
alter table workspaces add column product_profile jsonb;
alter table workspaces add constraint workspaces_product_profile_shape check (
  product_profile is null or (
    jsonb_typeof(product_profile) = 'object'
    and coalesce(product_profile->>'offering_kind', '') in ('product', 'services')
    and (
      jsonb_typeof(coalesce(product_profile->'source', 'null'::jsonb)) = 'null'
      or (
        jsonb_typeof(product_profile->'source') = 'object'
        and coalesce(product_profile->'source'->>'kind', '') in ('url', 'text')
        and coalesce(product_profile->'source'->>'url', '') !~* '(linkedin\\.com|lnkd\\.in)'
      )
    )
    and (
      product_profile->>'confirmed_at' is null
      or (
        length(btrim(coalesce(product_profile->>'product', ''))) between 1 and 500
        and length(btrim(coalesce(product_profile->>'customer', ''))) between 1 and 500
        and length(btrim(coalesce(product_profile->>'value', ''))) between 1 and 500
      )
    )
  )
);

alter table memberships add column data_notice_ack_at timestamptz;
`;

// v10 (BP-04b): stage, sales cycle and pace (DATA_MODEL §3a/§3b/§3e, D168). Stage defaults are
// data: every config version owns its own rubric (copy on write), so records made under an
// older version keep reading it. Existing workspaces get NO default stage (DB-102 backfill):
// current_stage stays null, which Today shows as "Finish setup" and a blocker. Every
// membership gets its user_settings row (one per membership in v1), now and on insert.
const STAGE_DEFAULTS_V10 = `
alter table workspaces add column current_stage text
  check (current_stage in ('pre_seed','seed','series_a_plus'));
alter table workspaces add column sales_cycle text
  check (sales_cycle in ('lt_1m','1_3m','3_6m','6m_plus'));
alter table workspaces add column weekly_goal integer
  check (weekly_goal between 1 and 10);
alter table memberships add column time_budget_min integer
  check (time_budget_min in (10, 20, 30));
alter table memberships add column agent_card_seen_at timestamptz;

create table workspace_stage_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  changed_by uuid references memberships(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
-- One open row per workspace (DATA_MODEL §3a): a switch closes the old row first.
create unique index workspace_stage_history_one_open
  on workspace_stage_history (workspace_id) where ended_at is null;

create table icp_rubrics (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  created_at timestamptz not null default now()
);
create index icp_rubrics_ws on icp_rubrics (workspace_id, stage);

create table icp_criteria (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  rubric_id uuid not null references icp_rubrics(id) on delete restrict,
  position integer not null check (position between 1 and 10),
  label text not null check (length(btrim(label)) between 1 and 200),
  required boolean not null default false,
  freshness_days integer not null check (freshness_days between 1 and 3650),
  created_at timestamptz not null default now(),
  unique (rubric_id, position)
);

create table agent_configs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  version integer not null check (version >= 1),
  rubric_id uuid not null references icp_rubrics(id) on delete restrict,
  budgets jsonb not null default '{}'::jsonb,
  sequence_template jsonb not null default '{}'::jsonb,
  decision_rules jsonb not null default '{}'::jsonb,
  source text not null default 'seed' check (source in ('seed','edit','undo','switch')),
  created_at timestamptz not null default now(),
  unique (workspace_id, stage, version)
);

-- Editable thresholds (DATA_MODEL §3e). stage is null for a rule that follows the sales
-- cycle rather than the stage (the slip-flag defaults, D168), so it survives a switch.
create table stage_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text check (stage in ('pre_seed','seed','series_a_plus')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  value numeric not null check (value >= 0),
  is_judgment boolean not null default true,
  effective_from timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index stage_rules_one_per_key on stage_rules (workspace_id, stage, key) nulls not distinct;

-- Per user settings (DATA_MODEL §3a, D168): one row per membership in v1.
create table user_settings (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null unique references memberships(id) on delete restrict,
  li_notice_accepted_at timestamptz,
  li_daily_cap integer not null default 15 check (li_daily_cap between 0 and 30),
  key_remaps jsonb not null default '{}'::jsonb,
  plain_language boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function _membership_user_settings() returns trigger language plpgsql as $fn$
begin
  insert into user_settings (membership_id) values (new.id) on conflict (membership_id) do nothing;
  return new;
end
$fn$;
create trigger memberships_user_settings after insert on memberships
  for each row execute function _membership_user_settings();

-- Backfill (DB-102): every existing membership gets its settings row; no stage is guessed.
insert into user_settings (membership_id) select id from memberships on conflict (membership_id) do nothing;

create trigger stage_rules_touch before update on stage_rules for each row execute function _set_updated_at();
create trigger user_settings_touch before update on user_settings for each row execute function _set_updated_at();
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, name: "0001_core", sql: CORE_V1 },
  { version: 2, name: "0002_backups_devices", sql: BACKUPS_DEVICES_V2 },
  { version: 3, name: "0003_run_log", sql: RUN_LOG_V3 },
  { version: 4, name: "0004_jobs", sql: JOBS_V4 },
  { version: 5, name: "0005_agent_questions", sql: AGENT_QUESTIONS_V5 },
  { version: 6, name: "0006_cost_ledger", sql: COST_LEDGER_V6 },
  { version: 7, name: "0007_mail", sql: MAIL_V7 },
  { version: 8, name: "0008_sources_evidence", sql: SOURCES_EVIDENCE_V8 },
  { version: 9, name: "0009_setup_profile", sql: SETUP_PROFILE_V9 },
  { version: 10, name: "0010_stage_defaults", sql: STAGE_DEFAULTS_V10 },
];
