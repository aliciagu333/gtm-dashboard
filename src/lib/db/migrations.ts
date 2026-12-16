import { SUPPRESSION_V40 } from "./sql/suppression-v40";
import { SCHEDULER_V37 } from "./sql/scheduler-v37";
import { SHARED_V94 } from "./sql/shared-v94";
import { AGENCY_V97 } from "./sql/agency-v97";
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

import { LINKEDIN_V46 } from "./sql/linkedin-v46";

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

// v9 (BP-03c, D161, DATA_MODEL §3b): where a public signal, its kind of QX fact and the quarantine's
// injection flag are stored. Append-only: existing sources read signal null and not suspected,
// existing claims read field null. A suspected source is kept out of every draft (BP-06+).
const QX_SIGNALS_V9 = `
alter table sources add column signal text
  check (signal is null or signal in ('news', 'hiring', 'funding', 'launch', 'docs', 'github'));
alter table sources add column injection_suspected boolean not null default false;
alter table evidence_claims add column field text check (field is null or field ~ '^[a-z][a-z_]*$');
create index sources_ws_signal on sources (workspace_id, signal) where signal is not null;
`;

// v10 (BP-04a, D167): setup step 2's confirmed "what you sell" and the data-use notice
// acknowledgement (DATA_MODEL §3a). product_profile holds product, customer, value, the
// offering kind (product / services; BP-04b's plain-language default reads
// product_profile->>'offering_kind', D111), the source (a URL or the founder's own text), a
// revision number and confirmed_at (null while it is a draft). A confirmed profile must have
// all three answers; a source URL is never LinkedIn (no LinkedIn-derived data). Backfill
// (DB-102): the workspace BP-01a created keeps null in both columns, which means "not done",
// so setup resumes at the notice; nothing is guessed.
const SETUP_PROFILE_V10 = `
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

// v11 (BP-04b): stage, sales cycle and pace (DATA_MODEL §3a/§3b/§3e, D168). Stage defaults are
// data: every config version owns its own rubric (copy on write), so records made under an
// older version keep reading it. Existing workspaces get NO default stage (DB-102 backfill):
// current_stage stays null, which Today shows as "Finish setup" and a blocker. Every
// membership gets its user_settings row (one per membership in v1), now and on insert.
const STAGE_DEFAULTS_V11 = `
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

// v12 (BP-05a, DATA_MODEL §3b/§3d/§4/§5, D169, D170): the research engine. Step 0 per stage,
// segments, accounts with the Account state machine (every transition listed; a guard that
// reads a table a later prompt builds rejects until that prompt adds it), criterion checks
// with database-set expiry, the integer-only account_fit view, people, the workspace
// do-not-contact list, per-founder suppression hashes with the pepper kept in the database,
// and foreign keys from BP-03e's sends and replies to people and accounts (NOT VALID, so rows
// written before people existed are kept as they are, DB-102). Nothing here invents a row for
// an existing workspace except the pepper, which every database needs once.
const RESEARCH_ENGINE_V12 = `
-- Per-founder pepper (D169): random, created once, never rotated (D101), kept in the database so
-- every backup and restore keeps hashes matching. Not a secret like the Claude key; never shown.
create table founder_pepper (
  id boolean primary key default true check (id),
  pepper text not null check (pepper ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
insert into founder_pepper (pepper)
  values (encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'));
create function _founder_pepper_frozen() returns trigger language plpgsql as $fn$
begin
  raise exception 'the pepper is never changed or removed (D101, D169)';
end $fn$;
create trigger founder_pepper_frozen before update or delete on founder_pepper for each row execute function _founder_pepper_frozen();

-- Hypothesis tab (segments) and step 0 (one row per workspace and stage).
create table segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  hypothesis text not null check (length(btrim(hypothesis)) between 1 and 2000),
  keep_kill_rule text not null check (length(btrim(keep_kill_rule)) between 1 and 1000),
  kill_signal text,
  state text not null default 'active' check (state in ('active','keep','reframe','killed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index segments_ws on segments (workspace_id, state);

create table step0_inputs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  payload jsonb not null default '{}'::jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, stage)
);

-- T (DATA_MODEL §3b step0_inputs): no research batch without step 0 for the current stage.
create function step0_done(p_ws uuid) returns boolean language sql stable as $fn$
  select exists (
    select 1 from step0_inputs s join workspaces w on w.id = s.workspace_id
     where s.workspace_id = p_ws and w.current_stage is not null and s.stage = w.current_stage and s.completed_at is not null)
$fn$;
create function _jobs_research_needs_step0() returns trigger language plpgsql as $fn$
begin
  if new.kind = 'research' and not step0_done(new.workspace_id) then
    raise exception 'Finish step 0 first (no research batch without step 0 for the current stage)';
  end if;
  return new;
end $fn$;
create trigger jobs_research_needs_step0 before insert on jobs for each row execute function _jobs_research_needs_step0();

-- A step-0 pattern confirmation makes a new config version (STEP0.pattern.confirm).
alter table agent_configs drop constraint agent_configs_source_check;
alter table agent_configs add constraint agent_configs_source_check check (source in ('seed','edit','undo','switch','step0'));

create table accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  domain_norm text not null check (domain_norm ~ '^[a-z0-9][a-z0-9.-]*\\.[a-z0-9-]+$' and domain_norm !~* '(^|\\.)(linkedin\\.com|lnkd\\.in)$'),
  domain_hash text check (domain_hash is null or domain_hash ~ '^[0-9a-f]{64}$'),
  name text not null check (length(btrim(name)) between 1 and 300),
  registry_ids jsonb not null default '[]'::jsonb,
  segment_id uuid references segments(id) on delete restrict,
  status text not null default 'universe' check (status in
    ('universe','watch','queued','awaiting_owner','approved','in_sequence','replied','meeting','opportunity','won','lost','suppressed','parked')),
  status_reason text,
  tier text check (tier is null or tier in ('A','B','C','D')),
  research_depth text check (research_depth is null or research_depth in ('one_to_one','one_to_few','one_to_many')),
  owner_user_id uuid,
  snoozed_until timestamptz,
  disqualifier text,
  trigger_at timestamptz,
  ended_at timestamptz,
  researched_at timestamptz,
  research_stop_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, domain_norm)
);
create index accounts_ws_status_tier on accounts (workspace_id, status, tier);
create index accounts_ws_name on accounts (workspace_id, lower(name));

create table account_status_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  "from" text not null,
  "to" text not null,
  reason text,
  actor text not null default 'system',
  at timestamptz not null default now()
);
create index account_status_history_account on account_status_history (account_id, at);
create function _append_only() returns trigger language plpgsql as $fn$
begin
  raise exception '% is append-only', tg_table_name;
end $fn$;
create trigger account_status_history_append_only before update or delete on account_status_history
  for each row execute function _append_only();

create table people (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 300),
  title text,
  role_reason text,
  email text check (email is null or email ~ '^[^@\\s]+@[^@\\s]+$'),
  email_hash text check (email_hash is null or email_hash ~ '^[0-9a-f]{64}$'),
  email_status text not null default 'unverified' check (email_status in ('unverified','valid','invalid','founder_confirmed')),
  email_verified_via text check (email_verified_via is null or email_verified_via in ('published_source','gmail_history','founder')),
  email_checked_at timestamptz,
  email_confirmed_by uuid,
  region text check (region is null or region in ('us','eu','uk','ca','other','unknown')),
  uk_sole_trader boolean,
  casl_proof_claim_id uuid references evidence_claims(id) on delete restrict,
  first_collected_at timestamptz not null default now(),
  linkedin_url text,
  linkedin_url_origin text check (linkedin_url_origin is null or linkedin_url_origin in ('founder_entered','public_page_link')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (linkedin_url is null or linkedin_url_origin is not null)
);
-- DB-36: emails compare trimmed and lower-case, so the unique key cannot be dodged by spelling.
create function _people_normalize() returns trigger language plpgsql as $fn$
begin
  if new.email is not null then
    new.email := lower(btrim(new.email));
    if new.email = '' then new.email := null; end if;
  end if;
  return new;
end $fn$;
create trigger people_normalize before insert or update on people for each row execute function _people_normalize();
create unique index people_ws_email on people (workspace_id, email) where email is not null;
create unique index people_ws_linkedin on people (workspace_id, linkedin_url) where linkedin_url is not null;
create index people_account on people (account_id);
create index people_ws_name on people (workspace_id, lower(name));

create table criterion_checks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  criterion_id uuid not null references icp_criteria(id) on delete restrict,
  state text not null check (state in ('met','not_met','unknown')),
  claim_id uuid references evidence_claims(id) on delete restrict,
  source_date timestamptz,
  is_regulation boolean not null default false,
  checked_at timestamptz not null default now(),
  expires_at timestamptz,
  override_by uuid,
  override_note text check (override_note is null or length(btrim(override_note)) between 1 and 1000),
  override_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, criterion_id),
  -- C (DATA_MODEL §3b): a met or not-met check carries its card, unless the founder overrode it
  -- with a note (CRIT.override, D361). An override without a card never counts toward N.
  check (state = 'unknown' or claim_id is not null or (override_note is not null and override_at is not null))
);
create index criterion_checks_account on criterion_checks (account_id);

-- T: expires_at = source_date + freshness_days (the criterion's window). No date, no expiry.
create function _criterion_checks_expiry() returns trigger language plpgsql as $fn$
declare d integer;
begin
  select freshness_days into d from icp_criteria where id = new.criterion_id;
  new.expires_at := case when new.source_date is null then null else new.source_date + make_interval(days => d) end;
  return new;
end $fn$;
create trigger criterion_checks_expiry before insert or update on criterion_checks
  for each row execute function _criterion_checks_expiry();

-- account_fit (DATA_MODEL §3b): integers only, never a percentage or score. Per account, the
-- newest check at each position of a rubric of the workspace's current stage; met counts only
-- with a card inside its window; a stale or missing check counts as unknown; required is read
-- from the active config (the newest version of the current stage).
create view account_fit as
with active as (
  select g.workspace_id, c.position, c.required
    from agent_configs g
    join workspaces w on w.id = g.workspace_id and w.current_stage = g.stage
    join icp_criteria c on c.rubric_id = g.rubric_id
   where g.version = (select max(x.version) from agent_configs x where x.workspace_id = g.workspace_id and x.stage = g.stage)
),
latest as (
  select distinct on (k.account_id, c.position)
         k.account_id, c.position, k.state, k.claim_id, k.expires_at, k.override_note
    from criterion_checks k
    join icp_criteria c on c.id = k.criterion_id
    join icp_rubrics r on r.id = c.rubric_id
    join workspaces w on w.id = k.workspace_id and w.current_stage = r.stage
   order by k.account_id, c.position, k.checked_at desc, k.updated_at desc
),
scored as (
  select a.id as account_id, a.workspace_id, act.position, act.required,
         (l.state = 'met' and l.claim_id is not null and l.expires_at > now()) as is_met,
         (l.state = 'not_met' and (l.override_note is not null or l.expires_at > now())) as is_not_met
    from accounts a
    join active act on act.workspace_id = a.workspace_id
    left join latest l on l.account_id = a.id and l.position = act.position
)
select account_id, workspace_id,
       (count(*) filter (where is_met))::int as met,
       (count(*) filter (where is_not_met))::int as not_met,
       (count(*) - count(*) filter (where is_met) - count(*) filter (where is_not_met))::int as unknown,
       (count(*) filter (where required and is_met))::int as required_met,
       (count(*) filter (where required))::int as required_total,
       count(*)::int as criteria_total
  from scored
 group by account_id, workspace_id;

-- Founder's do-not-contact list (DATA_MODEL §3b): hashed, never deleted (opt-out rows).
create table workspace_dnc (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null check (kind in ('person','email','domain')),
  value_hash text not null check (value_hash ~ '^[0-9a-f]{64}$'),
  reason text,
  created_at timestamptz not null default now(),
  unique (workspace_id, kind, value_hash)
);
create function _no_delete() returns trigger language plpgsql as $fn$
begin
  raise exception 'rows of % are never deleted', tg_table_name;
end $fn$;
create trigger workspace_dnc_no_delete before delete on workspace_dnc for each row execute function _no_delete();

-- suppression_global (DATA_MODEL §3d, D169): per founder (no workspace_id), hashed with the
-- pepper, kept by every deletion. An email row also carries its domain_hash but suppresses
-- only that address; a domain row (email_hash null) suppresses the whole domain.
create table suppression_global (
  id uuid primary key default gen_random_uuid(),
  email_hash text unique check (email_hash is null or email_hash ~ '^[0-9a-f]{64}$'),
  domain_hash text not null check (domain_hash ~ '^[0-9a-f]{64}$'),
  reason text not null check (reason in
    ('unsubscribe_link','reply_opt_out','not_interested','wrong_person','hard_bounce','complaint','dnc_manual','import')),
  first_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
-- DB-36: NULL email_hash must not let the same domain row in twice.
create unique index suppression_global_domain_only on suppression_global (domain_hash) where email_hash is null;
create trigger suppression_global_no_delete before delete on suppression_global for each row execute function _no_delete();
create function _suppression_global_add_only() returns trigger language plpgsql as $fn$
begin
  raise exception 'a suppression is never changed or removed (GC-D4)';
end $fn$;
create trigger suppression_global_add_only before update on suppression_global for each row execute function _suppression_global_add_only();

-- is_suppressed() (DATA_MODEL §5): called before research, drafting and sending. Callers pass
-- hashes made with the founder's pepper (src/lib/suppression/hash.ts).
create function is_suppressed(p_email_hash text, p_domain_hash text) returns boolean language sql stable as $fn$
  select exists (
    select 1 from suppression_global g
     where (p_email_hash is not null and g.email_hash = p_email_hash)
        or (p_domain_hash is not null and g.email_hash is null and g.domain_hash = p_domain_hash))
$fn$;

-- BP-03e's sends and replies point at people and accounts (D162). NOT VALID: rows written before
-- people existed keep their values; every new row is checked (DB-102, nothing invented).
alter table sends add constraint sends_person_fk foreign key (person_id) references people(id) on delete restrict not valid;
alter table sends add constraint sends_account_fk foreign key (account_id) references accounts(id) on delete restrict not valid;
alter table replies add constraint replies_person_fk foreign key (person_id) references people(id) on delete restrict not valid;
alter table replies add constraint replies_account_fk foreign key (account_id) references accounts(id) on delete restrict not valid;

-- Account state machine (DATA_MODEL §4, D169). Every listed transition is here; the guards
-- BP-05a can read are built (gates, N, required criteria, step 0, suppression, the 90-day
-- recontact rule, parked on a disqualifier). A transition whose guard reads a table a later
-- prompt builds is rejected, naming that prompt, until it adds its guard.
create function _account_transition_guard() returns trigger language plpgsql as $fn$
declare
  f record;
  pre_send constant text[] := array['universe','watch','queued','awaiting_owner','approved'];
  later text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'universe' then
      raise exception 'a new account starts in universe (DATA_MODEL §4)';
    end if;
    return new;
  end if;
  if new.status = old.status then
    return new;
  end if;
  select met, required_met, required_total into f from account_fit where account_id = new.id;
  if new.status = 'parked' then
    if not (old.status = any(pre_send)) then
      raise exception 'only an account before sending can be parked';
    end if;
    if new.disqualifier is null or btrim(new.disqualifier) = '' then
      raise exception 'parked needs a disqualifier';
    end if;
    return new;
  end if;
  if new.status = 'suppressed' then
    if not (
      (new.domain_hash is not null and is_suppressed(null, new.domain_hash))
      or (exists (select 1 from people p where p.account_id = new.id)
          and not exists (select 1 from people p where p.account_id = new.id
                           and (p.email_hash is null or not is_suppressed(p.email_hash, new.domain_hash))))
    ) then
      raise exception 'suppressed needs every contact at the account to be suppressed';
    end if;
    return new;
  end if;
  if old.status = 'universe' and new.status = 'watch' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 5 then
      raise exception 'universe to watch needs the gates to pass and N of at least 5';
    end if;
    return new;
  end if;
  if old.status = 'watch' and new.status = 'queued' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 7 or coalesce(f.required_met, 0) < coalesce(f.required_total, 0)
       or not step0_done(new.workspace_id) then
      raise exception 'watch to queued needs N of at least 7, the required criteria met and step 0 done';
    end if;
    return new;
  end if;
  if old.status in ('lost','in_sequence') and new.status = 'watch' then
    if new.domain_hash is not null and is_suppressed(null, new.domain_hash) then
      raise exception 'a suppressed account never returns to watch (GC-C5)';
    end if;
    if new.ended_at is null or new.trigger_at is null or new.trigger_at < new.ended_at + interval '90 days' then
      raise exception 'back to watch needs a new dated trigger at least 90 days after the end (GC-C5)';
    end if;
    return new;
  end if;
  later := case
    when old.status = 'queued' and new.status = 'awaiting_owner' then 'BP-06 (sourced Why them and Why now, verified emails)'
    when old.status = 'awaiting_owner' and new.status = 'approved' then 'BP-09 (Owner approval)'
    when old.status = 'approved' and new.status = 'awaiting_owner' then 'BP-09 (Undo)'
    when old.status = 'approved' and new.status = 'in_sequence' then 'BP-12b (first step sent)'
    when old.status = 'in_sequence' and new.status = 'replied' then 'BP-15 (reply captured)'
    when old.status in ('replied','in_sequence') and new.status = 'meeting' then 'BP-16 (meeting booked)'
    when old.status = 'meeting' and new.status in ('opportunity','lost') then 'BP-17 (outcome confirmed)'
    when old.status = 'opportunity' and new.status in ('won','lost') then 'BP-18 (close with a reason)'
    else null end;
  if later is not null then
    raise exception 'account % to % waits for its guard in %', old.status, new.status, later;
  end if;
  raise exception 'account % to % is not an allowed transition (DATA_MODEL §4)', old.status, new.status;
end $fn$;
create trigger accounts_transition_guard before insert or update of status on accounts
  for each row execute function _account_transition_guard();

create function _account_status_history() returns trigger language plpgsql as $fn$
begin
  insert into account_status_history (workspace_id, account_id, "from", "to", reason)
    values (new.workspace_id, new.id, old.status, new.status, new.status_reason);
  return new;
end $fn$;
create trigger accounts_status_history after update of status on accounts
  for each row when (old.status is distinct from new.status) execute function _account_status_history();

create trigger segments_touch before update on segments for each row execute function _set_updated_at();
create trigger step0_inputs_touch before update on step0_inputs for each row execute function _set_updated_at();
create trigger accounts_touch before update on accounts for each row execute function _set_updated_at();
create trigger people_touch before update on people for each row execute function _set_updated_at();
create trigger criterion_checks_touch before update on criterion_checks for each row execute function _set_updated_at();
`;

// BP-19 (D540-D549): the learning loop. `lessons` holds every weekly finding and proposed change
// (LEARNING §4) with its structured fields; the stored statement is never shown or emailed (the
// sentence is rebuilt from the fields, LG-3). `lesson_decisions` records Keep / Undo / rollback /
// rule-prompt choices. `learning_canaries` is the CT-W learning-canary store: at most one running
// change per bucket (LG-4), never above 20% of sends. `learning_weeks` makes the weekly job run
// once per week across tabs (D542). `learning_settings` holds the north-star target (F-S7-09).
const LEARNING_V61 = `
create table lessons (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  week text not null check (week ~ '^[0-9]{4}-W[0-9]{2}$'),
  kind text not null check (kind in ('change','lesson','rule_prompt')),
  statement text not null default '',
  metric text not null check (metric ~ '^[a-z][a-z0-9_]{0,62}$'),
  n integer not null check (n >= 0),
  events integer not null check (events >= 0 and events <= n),
  baseline_n integer check (baseline_n >= 0),
  baseline_events integer check (baseline_events >= 0),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  verdict text not null check (verdict in ('too_early','directional','lesson')),
  prob_better numeric check (prob_better between 0 and 1),
  is_judgment boolean not null default false,
  bucket text check (bucket ~ '^[a-z][a-z0-9_]{0,62}$'),
  change jsonb check (change is null or jsonb_typeof(change) = 'object'),
  rule_key text,
  proposed_by text not null,
  status text not null default 'proposed'
    check (status in ('proposed','refused','canary','kept','undone','rolled_back','acted','dismissed')),
  refusal_rule text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'refused') = (refusal_rule is not null)),
  check (kind <> 'change' or bucket is not null)
);
create index lessons_ws_week on lessons (workspace_id, week);

create table lesson_decisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  lesson_id uuid not null references lessons(id) on delete restrict,
  decision text not null check (decision in ('keep','undo','rollback','act','dismiss')),
  actor_kind text not null check (actor_kind in ('user','system')),
  actor_id text,
  choice text,
  reason text,
  created_at timestamptz not null default now()
);
create index lesson_decisions_lesson on lesson_decisions (lesson_id);

create table learning_canaries (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  change_id text not null,
  bucket text not null,
  share numeric not null check (share > 0 and share <= 0.2),
  approved_by text not null check (length(approved_by) > 0),
  status text not null default 'running' check (status in ('running','kept','undone','rolled_back')),
  reason text,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index learning_canaries_one_running on learning_canaries (workspace_id, bucket) where status = 'running';

create table learning_weeks (
  workspace_id uuid not null references workspaces(id) on delete restrict,
  week text not null check (week ~ '^[0-9]{4}-W[0-9]{2}$'),
  job text not null check (job in ('lessons','email')),
  done_at timestamptz not null default now(),
  primary key (workspace_id, week, job)
);

create table learning_settings (
  workspace_id uuid primary key references workspaces(id) on delete restrict,
  north_target numeric check (north_target is null or north_target > 0),
  north_accounts integer check (north_accounts is null or north_accounts > 0),
  updated_at timestamptz not null default now()
);

create trigger lessons_touch before update on lessons for each row execute function _set_updated_at();
create trigger learning_settings_touch before update on learning_settings for each row execute function _set_updated_at();
`;

// BP-19 (D541): the allocator logs the arm on each sequence. BP-07 creates "sequences"
// (version 19) and merges first (build_queue merges_after); the guard only keeps a branch
// database without BP-07 opening.
const SEQUENCE_ARMS_V62 = `
do $do$
begin
  if to_regclass('sequences') is not null then
    alter table sequences add column if not exists skeleton_id text;
    alter table sequences add column if not exists arm_prob numeric check (arm_prob is null or (arm_prob > 0 and arm_prob <= 1));
    alter table sequences add column if not exists canary boolean not null default false;
  end if;
end
$do$;
`;

/**
 * BP-23 (D560, D565): notification preferences, data-rights requests and the erasure log.
 * erasure_log is append-only and holds only hashes (a value with "@" is refused); it is mirrored
 * in the device keep store and an add-only Drive file so every restore replays it (DB-98).
 */
// BP-23 (D561, D566): a new database adopts the pepper kept by a workspace deletion, so the kept
// suppression hashes still match after a later sign-up. Only while the database holds no hash at
// all (no suppression row, no erasure row), only inside a transaction that set the flag, and never
// a delete: every other change still raises.
// BP-23 (D569, DATA_MODEL §8, DB-97): erase_person may mask the erased person's name and email
// inside a stored page snapshot, in place and same length (other claims' quote offsets hold).
// Only under the transaction-local erase flag, only snapshot_text, only the same length;
// everything else about a source stays frozen (WEB-32).
const SNAPSHOT_ERASE_V69 = `
create or replace function _sources_snapshot_frozen() returns trigger language plpgsql as $fn$
begin
  if current_setting('gtm.erase_person', true) = 'on'
     and new.snapshot_text is distinct from old.snapshot_text
     and char_length(new.snapshot_text) = char_length(old.snapshot_text)
     and (to_jsonb(new) - 'snapshot_text') = (to_jsonb(old) - 'snapshot_text') then
    return new;
  end if;
  if new.url is distinct from old.url or new.host is distinct from old.host
     or new.snapshot_text is distinct from old.snapshot_text or new.content_hash is distinct from old.content_hash
     or new.outcome is distinct from old.outcome or new.fetched_at is distinct from old.fetched_at then
    raise exception 'a source snapshot is never changed after it is stored (WEB-32)';
  end if;
  return new;
end $fn$;
`;

const PEPPER_ADOPT_V68 = `
create or replace function _founder_pepper_frozen() returns trigger language plpgsql as $fn$
begin
  if tg_op = 'UPDATE'
     and coalesce(current_setting('gtm.adopt_pepper', true), '') = 'on'
     and not exists (select 1 from suppression_global)
     and not exists (select 1 from erasure_log) then
    return new;
  end if;
  raise exception 'the pepper is never changed or removed (D101, D169)';
end $fn$;
`;

// BP-29 (D620, D621, D623): saved views; notification toggles as keys on BP-23's notif_prefs (no
// new table); and the purge clock people.first_collected_at, which nothing may move.
const EXTRAS_V85 = `
create table saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  owner_user_id uuid,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('research','sequences')),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  sort jsonb not null default '{}'::jsonb check (jsonb_typeof(sort) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

alter table notif_prefs add column value jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object');

create function _people_first_collected_frozen() returns trigger language plpgsql as $fn$
begin
  if new.first_collected_at is distinct from old.first_collected_at then
    raise exception 'first_collected_at is set once and never moved (D623, GC-G4)' using errcode = 'check_violation';
  end if;
  return new;
end $fn$;
create trigger people_first_collected_frozen before update of first_collected_at on people
  for each row execute function _people_first_collected_frozen();
`;

const NOTIFY_RIGHTS_V67 = `
create table notif_prefs (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null unique references memberships(id) on delete restrict,
  digest_time text not null default '08:00' check (digest_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  tz text not null check (length(btrim(tz)) between 1 and 64),
  also_email_me boolean not null default false,
  last_digest_due_at timestamptz,
  updated_at timestamptz not null default now()
);

create table dsr_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  person_ref text not null check (length(person_ref) between 3 and 128 and position('@' in person_ref) = 0),
  type text not null check (type in ('export','delete')),
  logged_by text not null check (length(btrim(logged_by)) between 1 and 64),
  status text not null default 'open' check (status in ('open','in_progress','done')),
  due_at timestamptz not null,
  done_at timestamptz,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  check ((status = 'done') = (done_at is not null))
);
create index dsr_requests_open on dsr_requests (workspace_id, due_at) where status <> 'done';

create table erasure_log (
  id uuid primary key default gen_random_uuid(),
  identifier_hash text not null check (length(identifier_hash) between 3 and 128 and position('@' in identifier_hash) = 0),
  requested_at timestamptz not null,
  completed_at timestamptz
);
create unique index erasure_log_once on erasure_log (identifier_hash);

create function _erasure_log_append_only() returns trigger language plpgsql as $fn$
begin
  raise exception 'erasure_log is append-only: % refused', tg_op using errcode = 'check_violation';
end $fn$;
create trigger erasure_log_append_only before update or delete on erasure_log
  for each row execute function _erasure_log_append_only();
`;

// BP-15 (D500-D509, migration block 49-51): reply_drafts (DATA_MODEL §3d; the body versions live in
// BP-07's message_bodies.reply_draft_id), the replies columns triage writes (intent_by, resume_on,
// handled_at), a re-label that may add an opt-out but never remove one, the account move
// in_sequence -> replied made by the reply insert itself (D169), and the person a wrong-person
// do-not-contact row names (GC-C4). A table of a prompt that may merge later (message_bodies,
// BP-07) is touched only when present, so this migration applies on any database at version 12+.
const REPLIES_V49 = `
alter table replies add column intent_by text check (intent_by is null or intent_by in ('code','model','owner'));
alter table replies add column resume_on date;
alter table replies add column handled_at timestamptz;
alter table workspace_dnc add column person_id uuid references people(id) on delete restrict;
create index workspace_dnc_person on workspace_dnc (workspace_id, person_id) where person_id is not null;

create table reply_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  reply_id uuid not null references replies(id) on delete cascade,
  intent text check (intent is null or intent in ('meeting_request','interested','question_objection','referral','wrong_person',
    'not_now','not_interested','unsubscribe','out_of_office','unsure')),
  action text check (action is null or action in ('book','answer','ask_for_owner','close_note','none')),
  decision text check (decision is null or length(decision) <= 300),
  version integer not null default 1 check (version >= 1),
  status text not null default 'draft' check (status in ('draft','held','approved','dont_reply','superseded','sent')),
  review text check (review is null or review in ('ok','held')),
  review_notes jsonb not null default '[]'::jsonb check (jsonb_typeof(review_notes) = 'array'),
  claim_ids text[] not null default '{}',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One live suggestion per reply (JOB-28: handling a reply twice makes one draft).
create unique index reply_drafts_one_live on reply_drafts (reply_id) where status in ('draft','held','approved');
create index reply_drafts_ws on reply_drafts (workspace_id, created_at);
create trigger reply_drafts_touch before update on reply_drafts for each row execute function _set_updated_at();

do $do$
begin
  if to_regclass('public.message_bodies') is not null then
    alter table message_bodies add constraint message_bodies_reply_draft_fk
      foreign key (reply_draft_id) references reply_drafts(id) on delete cascade;
  end if;
end $do$;

-- DATA_MODEL §3d: a re-label may add a suppression, never remove one (GC-C1, D101).
create function _replies_relabel_guard() returns trigger language plpgsql as $fn$
begin
  if old.intent in ('unsubscribe','not_interested') and new.intent is distinct from old.intent
     and (new.intent is null or new.intent not in ('unsubscribe','not_interested')) then
    raise exception 'an opt-out reply can never be re-labelled as something else (DATA_MODEL §3d)';
  end if;
  return new;
end $fn$;
create trigger replies_relabel_guard before update of intent on replies
  for each row execute function _replies_relabel_guard();

-- D169: the reply insert itself moves an account in sequence to replied (with its history row),
-- decided by code from the reply's existence and headers, never by a model label (GC-C1, D108).
create function _replies_account_replied() returns trigger language plpgsql as $fn$
declare acc uuid;
begin
  if new.is_auto_reply then return new; end if;
  acc := new.account_id;
  if acc is null and new.person_id is not null then
    select account_id into acc from people where id = new.person_id;
  end if;
  if acc is not null then
    update accounts set status = 'replied', status_reason = 'reply captured'
     where id = acc and status = 'in_sequence';
  end if;
  return new;
end $fn$;
create trigger replies_account_replied after insert on replies
  for each row execute function _replies_account_replied();

-- The account guard gains BP-15's branch in place, keeping whatever branches earlier prompts
-- added: in_sequence -> replied only when a human reply from someone at the account exists (D169).
do $do$
declare src text; patched text;
begin
  src := pg_get_functiondef('_account_transition_guard()'::regprocedure);
  if strpos(src, 'BP-15 reply guard') > 0 then return; end if;
  patched := replace(src, '  later := case', $ins$  -- BP-15 reply guard (D169)
  if old.status = 'in_sequence' and new.status = 'replied' then
    if not exists (select 1 from replies r
                    left join people p on p.id = r.person_id
                    where coalesce(r.account_id, p.account_id) = new.id and not r.is_auto_reply) then
      raise exception 'in_sequence to replied needs a human reply from someone at the account (D169)';
    end if;
    return new;
  end if;
  later := case$ins$);
  if patched = src then
    raise exception 'BP-15: the account guard has no later-branch anchor to extend';
  end if;
  execute patched;
end $do$;
`;

// BP-06 (D380, D382): the append-only learning log, the proof library, account hypotheses, and
// the queued -> awaiting_owner guard on BP-05a's account state machine.
const ACCOUNT_PAGE_V16 = `
create table events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  workspace_id uuid not null references workspaces(id) on delete restrict,
  type text not null check (type in ('approve','skip','edit','reply','meeting','qualified','commitment','won','lost','deliverability','no_reply','evidence_wrong')),
  account_id uuid references accounts(id) on delete restrict,
  person_id uuid references people(id) on delete restrict,
  segment_id uuid references segments(id) on delete restrict,
  stage text,
  variant_id text,
  prompt_version text,
  config_version text,
  actor_kind text not null check (actor_kind in ('user','agent','system')),
  actor_id text,
  subject text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  source text not null,
  version integer not null default 1,
  at timestamptz not null default now()
);
create index events_ws_seq on events (workspace_id, seq);
create index events_account on events (account_id);
create index events_person on events (person_id);

-- Append-only (LEARNING §1, DATA_MODEL §8): every UPDATE and DELETE is refused, except the one
-- update erase_person() makes inside its own transaction, and that may change only person_id.
create function _events_append_only() returns trigger language plpgsql as $fn$
begin
  if tg_op = 'UPDATE' and current_setting('gtm.erase_person', true) = 'on'
     and new.person_id is null and old.person_id is not null
     and (to_jsonb(new) - 'person_id') = (to_jsonb(old) - 'person_id') then
    return new;
  end if;
  raise exception 'events is append-only (LEARNING §1): % refused', tg_op;
end $fn$;
create trigger events_append_only before update or delete on events
  for each row execute function _events_append_only();

create function erase_person(p_person uuid) returns integer language plpgsql as $fn$
declare n integer;
begin
  perform set_config('gtm.erase_person', 'on', true);
  update events set person_id = null where person_id = p_person;
  get diagnostics n = row_count;
  perform set_config('gtm.erase_person', 'off', true);
  return n;
end $fn$;

create table proof_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  customer_name text check (customer_name is null or length(btrim(customer_name)) between 1 and 300),
  outcome_metric text not null check (length(btrim(outcome_metric)) between 1 and 500),
  quote text check (quote is null or length(btrim(quote)) between 1 and 2000),
  permission text not null check (permission in ('named','logo','anonymized','none')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index proof_items_ws on proof_items (workspace_id);

create table account_hypotheses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  sentence text not null check (length(btrim(sentence)) between 1 and 500),
  why_them_claim uuid references evidence_claims(id) on delete restrict,
  why_now_claim uuid references evidence_claims(id) on delete restrict,
  why_you_proof uuid references proof_items(id) on delete restrict,
  against_claim uuid references evidence_claims(id) on delete restrict,
  against_none_found boolean not null default false,
  against_none_note text,
  -- The writer's validated rows as shown on the page: [{label, text, cardIds}] and the headline.
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array'),
  headline text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index account_hypotheses_account on account_hypotheses (account_id, created_at desc);

-- AI-43: the cards that tie a person's name, this company and a current role (agent 6). A
-- person counts as a verified contact only with such a card, or when the founder vouched.
alter table people add column source_claim_ids uuid[] not null default '{}';

-- CARD.wrong (F-S2-07): who flagged a card Wrong (flagged_wrong_at is BP-03b's) and why. Undo clears it; each flag and
-- undo is also an evidence_wrong event in the append-only log.
alter table evidence_claims add column flagged_wrong_by text;
-- Actor ids are text, as in audit_log.actor_id (D380).
alter table people alter column email_confirmed_by type text;
alter table evidence_claims add column flagged_wrong_note text check (flagged_wrong_note is null or length(btrim(flagged_wrong_note)) between 1 and 1000);

-- The review gate (AGENTS §0 rule 8, DATA_MODEL §4): the gaps that keep an account out of the
-- Owner's review. why_them / why_now: the newest hypothesis cites a card for each. email: at
-- least one contact, and every contact founder_confirmed, or valid with a role tie-in card (AI-43). stale_criterion: a met check
-- whose evidence has expired and has not been re-tiered (a re-tier turns it unknown).
create function account_review_gaps(p_account uuid) returns text[] language plpgsql stable as $fn$
declare h record; gaps text[] := array[]::text[];
begin
  select why_them_claim, why_now_claim into h from account_hypotheses
   where account_id = p_account order by created_at desc, id desc limit 1;
  if h.why_them_claim is null then gaps := array_append(gaps, 'why_them'); end if;
  if h.why_now_claim is null then gaps := array_append(gaps, 'why_now'); end if;
  if not exists (select 1 from people where account_id = p_account)
     or exists (select 1 from people where account_id = p_account
                 and not (email_status = 'founder_confirmed'
                          or (email_status = 'valid' and cardinality(source_claim_ids) > 0))) then
    gaps := array_append(gaps, 'email');
  end if;
  if exists (select 1 from criterion_checks where account_id = p_account and state = 'met'
              and expires_at is not null and expires_at < now()) then
    gaps := array_append(gaps, 'stale_criterion');
  end if;
  return gaps;
end $fn$;

-- BP-05a's state-machine guard, with its queued -> awaiting_owner branch built (DATA_MODEL §4).
create or replace function _account_transition_guard() returns trigger language plpgsql as $fn$
declare
  f record;
  pre_send constant text[] := array['universe','watch','queued','awaiting_owner','approved'];
  later text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'universe' then
      raise exception 'a new account starts in universe (DATA_MODEL §4)';
    end if;
    return new;
  end if;
  if new.status = old.status then
    return new;
  end if;
  select met, required_met, required_total into f from account_fit where account_id = new.id;
  if new.status = 'parked' then
    if not (old.status = any(pre_send)) then
      raise exception 'only an account before sending can be parked';
    end if;
    if new.disqualifier is null or btrim(new.disqualifier) = '' then
      raise exception 'parked needs a disqualifier';
    end if;
    return new;
  end if;
  if new.status = 'suppressed' then
    if not (
      (new.domain_hash is not null and is_suppressed(null, new.domain_hash))
      or (exists (select 1 from people p where p.account_id = new.id)
          and not exists (select 1 from people p where p.account_id = new.id
                           and (p.email_hash is null or not is_suppressed(p.email_hash, new.domain_hash))))
    ) then
      raise exception 'suppressed needs every contact at the account to be suppressed';
    end if;
    return new;
  end if;
  if old.status = 'universe' and new.status = 'watch' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 5 then
      raise exception 'universe to watch needs the gates to pass and N of at least 5';
    end if;
    return new;
  end if;
  if old.status = 'watch' and new.status = 'queued' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 7 or coalesce(f.required_met, 0) < coalesce(f.required_total, 0)
       or not step0_done(new.workspace_id) then
      raise exception 'watch to queued needs N of at least 7, the required criteria met and step 0 done';
    end if;
    return new;
  end if;
  if old.status in ('lost','in_sequence') and new.status = 'watch' then
    if new.domain_hash is not null and is_suppressed(null, new.domain_hash) then
      raise exception 'a suppressed account never returns to watch (GC-C5)';
    end if;
    if new.ended_at is null or new.trigger_at is null or new.trigger_at < new.ended_at + interval '90 days' then
      raise exception 'back to watch needs a new dated trigger at least 90 days after the end (GC-C5)';
    end if;
    return new;
  end if;
  if old.status = 'queued' and new.status = 'awaiting_owner' then
    if new.disqualifier is not null or cardinality(account_review_gaps(new.id)) > 0 then
      raise exception 'queued to awaiting_owner needs a sourced Why them and Why now and verified emails; gaps: %',
        array_to_string(account_review_gaps(new.id), ', ');
    end if;
    return new;
  end if;
  later := case
    when old.status = 'awaiting_owner' and new.status = 'approved' then 'BP-09 (Owner approval)'
    when old.status = 'approved' and new.status = 'awaiting_owner' then 'BP-09 (Undo)'
    when old.status = 'approved' and new.status = 'in_sequence' then 'BP-12b (first step sent)'
    when old.status = 'in_sequence' and new.status = 'replied' then 'BP-15 (reply captured)'
    when old.status in ('replied','in_sequence') and new.status = 'meeting' then 'BP-16 (meeting booked)'
    when old.status = 'meeting' and new.status in ('opportunity','lost') then 'BP-17 (outcome confirmed)'
    when old.status = 'opportunity' and new.status in ('won','lost') then 'BP-18 (close with a reason)'
    else null end;
  if later is not null then
    raise exception 'account % to % waits for its guard in %', old.status, new.status, later;
  end if;
  raise exception 'account % to % is not an allowed transition (DATA_MODEL §4)', old.status, new.status;
end $fn$;
`;

// BP-07 (DATA_MODEL §3a/§3c, D390, D391): the drafting tables, the footer guard on a step
// becoming ready, the ready-sequence gap on the review gate, and the reply stop on steps (GC-C1).
const DRAFTING_V19 = `
-- Footer identity (created here for the footer, its form is BP-11's, D390).
create table legal_identity (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references workspaces(id) on delete restrict,
  -- Saved as the founder types it (BP-11's form may save a partial identity); a blank field makes
  -- the identity incomplete: the reader answers null and lists it, and no step can become ready
  -- (the guard below), so nothing sends (GC-F2, D395).
  legal_entity text not null default '' check (length(legal_entity) <= 300),
  postal_address text not null default '' check (length(postal_address) <= 500),
  privacy_url text not null default '' check (btrim(privacy_url) = '' or (privacy_url ~* '^https://' and length(privacy_url) <= 2000)),
  sender_name text not null default '' check (length(sender_name) <= 200),
  reply_to_email text not null default '' check (length(reply_to_email) <= 320),
  retention_months integer not null default 12 check (retention_months between 1 and 120),
  edgar_user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A voice per person (sender): pasted samples only (D390) and the tone dials.
create table voice_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  person_ref text not null default 'owner',
  samples jsonb not null default '[]'::jsonb check (jsonb_typeof(samples) = 'array'),
  profile jsonb not null default '{}'::jsonb check (jsonb_typeof(profile) = 'object'),
  dials jsonb not null default '{}'::jsonb check (jsonb_typeof(dials) = 'object'),
  judge_status text not null default 'not_yet_checked' check (judge_status in ('not_yet_checked','checked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, person_ref)
);

-- An account's whole plan. One live sequence per account (a new version supersedes the old).
create table sequences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  version integer not null check (version >= 1),
  status text not null default 'draft'
    check (status in ('draft','ready','approved','active','paused','ended','superseded','cancelled')),
  content_hash text,
  skeleton_id text,
  label text,
  evidence_level text check (evidence_level in ('strong','some','none')),
  agent_run_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, version)
);
create unique index sequences_one_live on sequences (account_id)
  where status not in ('ended','superseded','cancelled');

create table sequence_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  sequence_id uuid not null references sequences(id) on delete restrict,
  person_id uuid references people(id) on delete restrict,
  step_no integer not null check (step_no >= 1),
  day_offset integer not null check (day_offset >= 0),
  channel text not null check (channel in ('email','linkedin_manual','linkedin_connect_note','linkedin_message')),
  status text not null default 'draft'
    check (status in ('draft','ready','approved','scheduled','preflight','sending','sent','failed_not_sent',
                      'send_unknown','cancelled','blocked','to_paste','pasted','marked_sent')),
  unusual_reasons text[] not null default '{}',
  chosen_option smallint check (chosen_option is null or chosen_option between 1 and 2),
  cancel_reason text,
  scheduled_for timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sequence_steps_due on sequence_steps (status, scheduled_for);
create index sequence_steps_seq on sequence_steps (sequence_id, step_no);

-- Text versions of a step (or, from BP-15, a reply draft). Bodies sit apart (DATA_MODEL §1).
create table message_bodies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  step_id uuid references sequence_steps(id) on delete cascade,
  reply_draft_id uuid,
  version integer not null default 1 check (version >= 1),
  subject text not null default '',
  body text not null,
  author text not null check (author in ('agent','owner','founder')),
  claim_ids text[] not null default '{}',
  unverified_ack_by text,
  agent_run_id uuid,
  created_at timestamptz not null default now(),
  check ((step_id is null) <> (reply_draft_id is null))
);
create index message_bodies_step on message_bodies (step_id, version desc, created_at desc);

create trigger legal_identity_touch before update on legal_identity for each row execute function _set_updated_at();
create trigger voice_profiles_touch before update on voice_profiles for each row execute function _set_updated_at();
create trigger sequences_touch before update on sequences for each row execute function _set_updated_at();
create trigger sequence_steps_touch before update on sequence_steps for each row execute function _set_updated_at();

-- GC-F1 (T half; the App half is src/lib/drafts/rules.ts): an email step becomes ready only when
-- its newest body carries the full footer from legal_identity: sender entity, postal address,
-- privacy notice link and the unsubscribe line.
create function _sequence_step_ready_guard() returns trigger language plpgsql as $fn$
declare b text; li record;
begin
  if new.status <> 'ready' or (tg_op = 'UPDATE' and old.status = 'ready') or new.channel <> 'email' then
    return new;
  end if;
  select body into b from message_bodies where step_id = new.id order by version desc, created_at desc, id desc limit 1;
  select legal_entity, postal_address, privacy_url into li from legal_identity where workspace_id = new.workspace_id;
  if b is null then
    raise exception 'a step becomes ready only with a body that carries the footer (GC-F1)';
  end if;
  if li.legal_entity is null or btrim(li.legal_entity) = '' or btrim(li.postal_address) = '' or btrim(li.privacy_url) = '' then
    raise exception 'a step becomes ready only once the footer identity is set (legal_identity, GC-F1)';
  end if;
  if strpos(b, li.legal_entity) = 0 or strpos(b, li.postal_address) = 0 or strpos(b, li.privacy_url) = 0
     or b !~* 'unsubscribe' then
    raise exception 'a step becomes ready only when its body carries the full footer: sender, postal address, privacy link and unsubscribe (GC-F1)';
  end if;
  return new;
end $fn$;
create trigger sequence_steps_ready_guard before insert or update of status on sequence_steps
  for each row execute function _sequence_step_ready_guard();

-- The send outbox and replies point at real steps (GC-C1).
alter table sends add constraint sends_step_id_fkey foreign key (step_id) references sequence_steps(id) on delete restrict;
alter table replies add constraint replies_step_id_fkey foreign key (step_id) references sequence_steps(id) on delete set null;

-- The review gate gains BP-07's gap: a ready sequence (a live sequence with steps, every one ready).
create or replace function account_review_gaps(p_account uuid) returns text[] language plpgsql stable as $fn$
declare h record; gaps text[] := array[]::text[]; seq uuid;
begin
  select why_them_claim, why_now_claim into h from account_hypotheses
   where account_id = p_account order by created_at desc, id desc limit 1;
  if h.why_them_claim is null then gaps := array_append(gaps, 'why_them'); end if;
  if h.why_now_claim is null then gaps := array_append(gaps, 'why_now'); end if;
  if not exists (select 1 from people where account_id = p_account)
     or exists (select 1 from people where account_id = p_account
                 and not (email_status = 'founder_confirmed'
                          or (email_status = 'valid' and cardinality(source_claim_ids) > 0))) then
    gaps := array_append(gaps, 'email');
  end if;
  if exists (select 1 from criterion_checks where account_id = p_account and state = 'met'
              and expires_at is not null and expires_at < now()) then
    gaps := array_append(gaps, 'stale_criterion');
  end if;
  select id into seq from sequences where account_id = p_account
     and status not in ('ended','superseded','cancelled') limit 1;
  if seq is null
     or not exists (select 1 from sequence_steps where sequence_id = seq)
     or exists (select 1 from sequence_steps where sequence_id = seq and status <> 'ready') then
    gaps := array_append(gaps, 'sequence');
  end if;
  return gaps;
end $fn$;

-- BP-03e's reply stop, now also on steps (D162, GC-C1): a human reply cancels every unsent send on
-- its thread or to its sender, and every unsent step of the account's sequences.
create or replace function _replies_stop_sends() returns trigger language plpgsql as $fn$
declare acc uuid;
begin
  if not new.is_auto_reply then
    update sends set status = 'cancelled', cancel_reason = 'reply'
     where workspace_id = new.workspace_id
       and status = 'queued'
       and ((thread_id is not null and thread_id = new.thread_id)
            or lower(recipient) = lower(new.from_address));
    acc := new.account_id;
    if acc is null and new.person_id is not null then
      select account_id into acc from people where id = new.person_id;
    end if;
    if acc is not null then
      update sequence_steps st set status = 'cancelled', cancel_reason = 'reply'
       where st.workspace_id = new.workspace_id
         and st.status in ('draft','ready','approved','scheduled','preflight','blocked','to_paste','pasted')
         and st.sequence_id in (select s.id from sequences s where s.account_id = acc);
    end if;
  end if;
  return new;
end
$fn$;
`;

const OUTREACH_COMPLIANCE_V31 = `
-- BP-11 (D440, D441): opt-out events, sending-domain verdicts, the send mode, the region source.
-- Opt-out events (DATA_MODEL §3d): one row per opt-out caught; confirmation due 48 h after receipt.
create table opt_out_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  person_id uuid references people(id) on delete restrict,
  source text not null check (source in ('reply','unsubscribe_link','manual','import')),
  reply_id uuid references replies(id) on delete set null,
  received_at timestamptz not null default now(),
  confirm_due_at timestamptz,
  confirmed_at timestamptz,
  leftover_found boolean not null default false,
  created_at timestamptz not null default now()
);
create index opt_out_events_due on opt_out_events (confirm_due_at) where confirmed_at is null;
create unique index opt_out_events_reply on opt_out_events (reply_id) where reply_id is not null;
create function _opt_out_events_due() returns trigger language plpgsql as $fn$
begin
  new.confirm_due_at := new.received_at + interval '48 hours';
  return new;
end $fn$;
create trigger opt_out_events_due before insert or update of received_at on opt_out_events
  for each row execute function _opt_out_events_due();
create trigger opt_out_events_no_delete before delete on opt_out_events for each row execute function _no_delete();

-- Sending domains (DATA_MODEL §3c, global: one row per domain, lower-case). A verdict is never
-- a pass by default: "unknown" until a check reads the record (BR-10).
create table sending_domains (
  id uuid primary key default gen_random_uuid(),
  domain text not null check (domain = lower(btrim(domain)) and length(domain) between 3 and 253),
  spf text not null default 'unknown' check (spf in ('pass','warn','fail','unknown','na')),
  dkim text not null default 'unknown' check (dkim in ('pass','warn','fail','unknown','na')),
  dmarc text not null default 'unknown' check (dmarc in ('pass','warn','fail','unknown','na')),
  spf_reason text,
  dkim_reason text,
  dmarc_reason text,
  dkim_selector text,
  signing_confirmed_at timestamptz,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index sending_domains_domain on sending_domains (lower(domain));
create trigger sending_domains_touch before update on sending_domains for each row execute function _set_updated_at();

-- The inbox step's choice: Gmail (app sends) or manual (copy and send yourself). Null = not chosen.
alter table workspaces add column send_mode text check (send_mode is null or send_mode in ('gmail','manual'));
-- The verified sending address of a connected mailbox (signed-in Gmail or an accepted alias, GC-A8).
alter table mailboxes add column from_address text;

-- Region is never guessed (D108): unknown until a sourced fact or the Owner sets it.
update people set region = 'unknown' where region is null;
alter table people alter column region set default 'unknown';
alter table people alter column region set not null;
alter table people add column region_source text check (region_source is null or region_source in ('sourced','owner'));
`;

// BP-20 (F-S7-10, D553): one row per judge version measured against labels. A judge counts only
// with kappa >= 0.7 on founder labels for its exact model and prompt; rows from "test-fixture"
// labels are kept for the record but can never validate a judge. Only the four judges for
// failure modes code can't check (AI-59: no generic metric).
const JUDGE_REPORTS_V64 = `
create table judge_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  judge text not null check (judge in ('voice','stage_stance','creepy','answers_question')),
  version text not null check (length(btrim(version)) between 1 and 100),
  model_id text not null check (length(btrim(model_id)) between 1 and 200),
  prompt_hash text not null check (length(btrim(prompt_hash)) between 1 and 200),
  label_source text not null check (label_source in ('founder','test-fixture')),
  n integer not null check (n > 0),
  tpr numeric not null check (tpr >= 0 and tpr <= 1),
  tnr numeric not null check (tnr >= 0 and tnr <= 1),
  kappa numeric not null check (kappa >= -1 and kappa <= 1),
  created_at timestamptz not null default now()
);
create index judge_reports_lookup on judge_reports (workspace_id, judge, model_id, prompt_hash, created_at desc);
`;

// v52 (BP-16, D512, DATA_MODEL §3d/§4): bookings read from the booking tool's own emails in the
// founder's Gmail (no webhooks, no server, D118). `booking_emails` keeps one row per Gmail message
// the capture recognised (or refused); `meetings` holds the meetings, deduped by the .ics UID
// (every UID that ever pointed at the meeting is kept in external_ids, JOB-20);
// `meeting_suggestions` holds calendar invitations that only the Owner can turn into a meeting.
// A trigger on meetings stops the account's sequence (GC-C3): queued sends to the account or its
// contacts are cancelled, and once BP-07's sequence_steps exists every unsent step too (dynamic
// SQL, so this migration references no table a later prompt builds). The Account guard
// replied/in_sequence -> meeting (D169) is patched into the live guard function in place, so it
// keeps whatever guards earlier-numbered migrations added.
const BOOKING_V52 = `
alter table workspaces add column booking_url text
  check (booking_url is null or (booking_url ~* '^https://[^[:space:]/]+\\.[^[:space:]/]+(/[^[:space:]]*)?$' and length(booking_url) <= 500));
alter table workspaces add column booking_tool text check (booking_tool is null or booking_tool in ('calendly','cal_com','other'));
alter table workspaces add column booking_test_started_at timestamptz;
alter table people add column booking_ref text check (booking_ref is null or booking_ref ~ '^[a-z0-9]{10,32}$');
create unique index people_booking_ref on people (workspace_id, booking_ref) where booking_ref is not null;

create table booking_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  message_id text not null,
  tool text not null check (tool in ('calendly','cal_com','invitation','unknown')),
  kind text not null check (kind in ('new','cancelled','rescheduled','unknown')),
  parsed jsonb not null default '{}'::jsonb,
  parse_status text not null check (parse_status in ('ok','rejected','unknown_format')),
  reject_reason text,
  is_test boolean not null default false,
  meeting_id uuid,
  received_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, message_id)
);
create index booking_emails_ws_status on booking_emails (workspace_id, parse_status, received_at);

create table meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid references accounts(id) on delete restrict,
  person_id uuid references people(id) on delete restrict,
  people uuid[] not null default '{}',
  invitee_email text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  attendee_tz text,
  booking_source text not null check (booking_source in ('calendly','cal_com','other_tool','manual','invitation')),
  external_id text not null,
  external_ids text[] not null default '{}',
  status text not null default 'booked'
    check (status in ('booked','rescheduled','cancelled','held','no_show','outcome_confirmed')),
  cancel_seen_at timestamptz,
  cancel_reason text,
  rescheduled_from timestamptz,
  replaced_by uuid references meetings(id) on delete restrict,
  first_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, external_id),
  check (ends_at is null or ends_at > starts_at)
);
create index meetings_ws_start on meetings (workspace_id, starts_at);
create index meetings_account on meetings (account_id);
alter table booking_emails add constraint booking_emails_meeting_fk foreign key (meeting_id) references meetings(id) on delete restrict;

create table meeting_suggestions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  message_id text not null,
  external_id text not null,
  account_id uuid not null references accounts(id) on delete restrict,
  person_id uuid references people(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz,
  attendee_tz text,
  text text not null,
  status text not null default 'open' check (status in ('open','accepted','dismissed')),
  meeting_id uuid references meetings(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, message_id)
);

-- GC-C3: a live meeting on an account stops its sequence, in the same transaction as the write.
create function _meetings_stop_sequence() returns trigger language plpgsql as $fn$
declare
  acc_status text;
begin
  if new.account_id is null or new.status = 'cancelled' then
    return new;
  end if;
  update sends set status = 'cancelled', cancel_reason = 'meeting_booked'
   where workspace_id = new.workspace_id and status = 'queued'
     and (account_id = new.account_id
          or lower(recipient) in (select lower(p.email) from people p where p.account_id = new.account_id and p.email is not null));
  if to_regclass('public.sequence_steps') is not null and to_regclass('public.sequences') is not null then
    execute 'update sequence_steps st set status = ''cancelled'', cancel_reason = ''meeting_booked''
               from sequences sq
              where st.sequence_id = sq.id and sq.account_id = $1
                and st.status in (''draft'',''ready'',''approved'',''scheduled'',''blocked'',''to_paste'',''pasted'')'
      using new.account_id;
  end if;
  select status into acc_status from accounts where id = new.account_id;
  if acc_status in ('in_sequence','replied') then
    update accounts set status = 'meeting', status_reason = 'meeting booked' where id = new.account_id;
  end if;
  return new;
end $fn$;
create trigger meetings_stop_sequence after insert or update of account_id, status on meetings
  for each row execute function _meetings_stop_sequence();

create function _meetings_touch() returns trigger language plpgsql as $fn$
begin
  new.updated_at := now();
  return new;
end $fn$;
create trigger meetings_touch before update on meetings for each row execute function _meetings_touch();
create trigger meeting_suggestions_touch before update on meeting_suggestions for each row execute function _meetings_touch();

-- D169 guard for replied / in_sequence -> meeting, patched into the live function (D512).
do $patch$
declare
  src text;
  marker constant text := 'when old.status in (''replied'',''in_sequence'') and new.status = ''meeting'' then ''BP-16 (meeting booked)''';
  guard constant text := '  if old.status in (''replied'',''in_sequence'') and new.status = ''meeting'' then
    if not exists (select 1 from meetings m where m.account_id = new.id and m.status <> ''cancelled'') then
      raise exception ''% to meeting needs a booked meeting (D169)'', old.status;
    end if;
    return new;
  end if;
  later := case';
begin
  src := pg_get_functiondef('_account_transition_guard'::regproc);
  if position(marker in src) = 0 then
    raise exception 'BP-16 guard patch: the waits-for-BP-16 line is missing from _account_transition_guard';
  end if;
  src := replace(src, marker, 'when false then null');
  if position('  later := case' in src) = 0 then
    raise exception 'BP-16 guard patch: no later := case in _account_transition_guard';
  end if;
  src := replace(src, '  later := case', guard);
  execute src;
end
$patch$;
`;

// v73 (BP-25, DATA_MODEL §3b, D580-D582, D586): research extras. Follows (one per account), champion
// moves (personal data: each cites a source; never LinkedIn, which sources already refuse), the
// free-source rate limits as settings (the database refuses a value above the published maximum:
// Companies House 600 per 5 minutes = 120 a minute, EDGAR 10 a second = 600 a minute), founder
// imports (users, waitlist, wins, losses), snooze-until-a-signal, top priority, and when the
// watch-list refresher last checked an account. The disconfirming fields on account_hypotheses
// (D583) belong with BP-06's table and land after it (D586).
const RESEARCH_EXTRAS_V73 = `
create table account_follows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete cascade,
  timing text not null check (timing in ('now', 'digest')),
  created_at timestamptz not null default now(),
  unique (account_id)
);

create table champion_moves (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  person_name text not null check (length(btrim(person_name)) between 1 and 300),
  person_email_hash text check (person_email_hash is null or person_email_hash ~ '^[0-9a-f]{64}$'),
  from_domain text,
  to_domain text not null,
  account_id uuid references accounts(id) on delete set null,
  source_id uuid not null references sources(id) on delete restrict,
  detected_by text not null check (detected_by in ('import', 'bounce', 'page')),
  status text not null default 'new' check (status in ('new', 'confirmed', 'dismissed')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index champion_moves_ws_status on champion_moves (workspace_id, status);

create function _source_limit_max(h text) returns integer language sql immutable as $fn$
  select case h
    when 'api.company-information.service.gov.uk' then 120
    when 'www.sec.gov' then 600
    when 'sec.gov' then 600
    when 'efts.sec.gov' then 600
    when 'data.sec.gov' then 600
    else 600 end
$fn$;

create table source_limits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  host text not null check (host ~ '^[a-z0-9.-]+$'),
  per_minute integer not null check (per_minute >= 1 and per_minute <= _source_limit_max(host)),
  per_day integer check (per_day is null or per_day >= 1),
  updated_at timestamptz not null default now(),
  unique (workspace_id, host)
);

create table founder_imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null check (kind in ('users', 'waitlist', 'wins', 'losses')),
  file_hash text not null,
  rows_total integer not null default 0 check (rows_total >= 0),
  rows_imported integer not null default 0 check (rows_imported >= 0),
  rows_bad integer not null default 0 check (rows_bad >= 0),
  rows_suppressed integer not null default 0 check (rows_suppressed >= 0),
  imported_at timestamptz not null default now()
);

alter table accounts add column snooze_signal boolean not null default false;
-- when the snooze began (a signal counts only if published after it) and when its signal fired
alter table accounts add column snoozed_at timestamptz;
alter table accounts add column snooze_fired timestamptz;
alter table accounts add column top_priority_reason text check (top_priority_reason is null or top_priority_reason in ('champion_move', 'referral'));
alter table accounts add column top_priority_at timestamptz;
alter table accounts add column watch_checked_at timestamptz;
-- a light row agent 1 found and nobody researched yet: a count and a paged search, not a list row
alter table accounts add column universe_light boolean not null default false;
create index accounts_ws_watch_checked on accounts (workspace_id, watch_checked_at nulls first) where status = 'watch';
`;

// BP-25 part 2 (D583, D586, D673): the disconfirming-evidence rule. An account enters the Owner's
// review (queued -> awaiting_owner, the review gate's new "disconfirm" gap) and an approval row is
// written only when the latest card has What argues against (against_claim) or None found
// (against_none_found; the columns are BP-06's). Approved and in-sequence accounts are untouched
// (no backfill; the checks run only on those two moves, and Undo's way back is not one of them).
// The researcher's counter-evidence searches are logged on the account (accounts.counter_searches),
// which None found without a note needs (2 or more, AGENTS agent 3). people.role_tag keeps the contact finder's role for the
// buying-group view (no second finder).
const DISCONFIRM_V74 = `
-- The buying-group view (F-S2-05) reads the role BP-06's contact finder mapped each person to.
alter table people add column role_tag text check (role_tag is null or role_tag ~ '^[a-z][a-z_]{0,39}$');
alter table accounts add column counter_searches integer not null default 0 check (counter_searches >= 0);
alter table account_hypotheses add constraint account_hypotheses_none_note_len
  check (against_none_note is null or length(against_none_note) between 1 and 1000);

create function account_against_answered(p_account uuid) returns boolean language sql stable as $fn$
  select coalesce((select h.against_claim is not null or h.against_none_found
                     from account_hypotheses h where h.account_id = p_account
                    order by h.created_at desc, h.id desc limit 1), false)
$fn$;

-- The review gate (BP-06/BP-07's account_review_gaps, enforced by accounts_transition_guard on
-- queued -> awaiting_owner) gains the disconfirm gap: "One more answer needed".
create or replace function account_review_gaps(p_account uuid) returns text[] language plpgsql stable as $fn$
declare h record; gaps text[] := array[]::text[]; seq uuid;
begin
  select why_them_claim, why_now_claim into h from account_hypotheses
   where account_id = p_account order by created_at desc, id desc limit 1;
  if h.why_them_claim is null then gaps := array_append(gaps, 'why_them'); end if;
  if h.why_now_claim is null then gaps := array_append(gaps, 'why_now'); end if;
  if not exists (select 1 from people where account_id = p_account)
     or exists (select 1 from people where account_id = p_account
                 and not (email_status = 'founder_confirmed'
                          or (email_status = 'valid' and cardinality(source_claim_ids) > 0))) then
    gaps := array_append(gaps, 'email');
  end if;
  if exists (select 1 from criterion_checks where account_id = p_account and state = 'met'
              and expires_at is not null and expires_at < now()) then
    gaps := array_append(gaps, 'stale_criterion');
  end if;
  select id into seq from sequences where account_id = p_account
     and status not in ('ended','superseded','cancelled') limit 1;
  if seq is null
     or not exists (select 1 from sequence_steps where sequence_id = seq)
     or exists (select 1 from sequence_steps where sequence_id = seq and status <> 'ready') then
    gaps := array_append(gaps, 'sequence');
  end if;
  if not account_against_answered(p_account) then
    gaps := array_append(gaps, 'disconfirm');
  end if;
  return gaps;
end $fn$;

create function _approvals_disconfirm_guard() returns trigger language plpgsql as $fn$
declare acc uuid;
begin
  if new.subject_type = 'sequence' then
    select account_id into acc from sequences where id = new.subject_id;
    if acc is not null and not account_against_answered(acc) then
      raise exception 'One more answer needed: an approval needs What argues against (against_claim) or None found (against_none_found) (D583)';
    end if;
  end if;
  return new;
end $fn$;
create trigger approvals_disconfirm_guard before insert on approvals
  for each row execute function _approvals_disconfirm_guard();
`;

// v76 (BP-26, D590, D592, D595; DATA_MODEL §3c/§3d): sending and reply extras.
// - tasks: one dated task per (kind, source_ref), so a re-run never doubles a task (not-now,
//   no-show slots, out-of-office delegate, referral, re-engagement). draft_id points at the
//   reply draft a no-show task offers (no FK: reply_drafts belongs to a later-merging prompt).
// - track_items: the other-channel checklists on the setup tracker, one row per (track, item).
// - mailboxes.mail_provider (gmail default / outlook); a 'disconnected' pause for Disconnect
//   Outlook; v1 has one workspace per database, so a mailbox written without workspace_id
//   belongs to that one workspace (refused when there is not exactly one).
// - sends: provider-neutral ids (CC-10): rename column gmail_message_id to provider_message_id
//   and thread_id to provider_thread_id (Gmail threadId / Graph conversationId).
// - replies: provider_message_id is the id every reader uses; the older gmail_message_id stays
//   in sync by trigger for rows written before this version.
// - reply_checks: kind 'outlook' holds Graph's delta link, one row per folder (Inbox, Junk
//   Email); workspace_id follows the mailbox when not given.
const SENDING_EXTRAS_V76 = `
create table tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kind text not null check (kind in ('not_now','no_show_slots','ooo_delegate','referral','re_engage')),
  account_id uuid references accounts(id) on delete cascade,
  person_id uuid references people(id) on delete cascade,
  due_at timestamptz not null,
  status text not null default 'open' check (status in ('open','done','dismissed','cancelled')),
  source_ref text not null check (length(source_ref) between 1 and 200),
  draft_id uuid,
  note text check (note is null or length(note) <= 500),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, source_ref)
);
create index tasks_due on tasks (workspace_id, status, due_at);
create index tasks_person on tasks (person_id);
create trigger tasks_touch before update on tasks for each row execute function _set_updated_at();

create table track_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  track text not null check (track in ('warm_intros','events','group_chats','demo_slots')),
  item_key text not null check (item_key ~ '^[a-z0-9_]{1,64}$'),
  done_at timestamptz,
  next_step text check (next_step is null or length(next_step) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, track, item_key)
);
create trigger track_items_touch before update on track_items for each row execute function _set_updated_at();

alter table mailboxes add column mail_provider text not null default 'gmail' check (mail_provider in ('gmail','outlook'));
-- D598: add one value to a column's check list as it stands now (later prompts may have widened it
-- before this version runs, e.g. BP-12a's owner/health/kill pauses and BP-14's founder_input).
create function _bp26_allow_value(tbl text, cname text, col text, val text, nullable boolean) returns void language plpgsql as $fn$
declare d text; vals text[];
begin
  select pg_get_constraintdef(c.oid) into d from pg_constraint c
   where c.conrelid = tbl::regclass and c.contype = 'c' and c.conname = cname;
  -- the list after "= ANY (" in either form Postgres prints: ARRAY['a'::text, ...] or '{a,b}'::text[]
  select coalesce(array_agg(distinct m[1]), array[]::text[]) into vals
    from regexp_matches(coalesce(substring(d from 'ANY \\((.*)$'), ''), '([a-z][a-z0-9_]*)', 'g') as m
   where m[1] <> 'text';
  if not (val = any(vals)) then vals := vals || val; end if;
  if d is not null then execute format('alter table %I drop constraint %I', tbl, cname); end if;
  execute format('alter table %I add constraint %I check (%s%I = any (%L::text[]))', tbl, cname,
                 case when nullable then format('%I is null or ', col) else '' end, col, vals);
end $fn$;
select _bp26_allow_value('mailboxes', 'mailboxes_paused_reason_check', 'paused_reason', 'disconnected', true);

create function _mailboxes_sole_workspace() returns trigger language plpgsql as $fn$
declare n integer;
begin
  if new.workspace_id is null then
    select count(*) into n from workspaces;
    if n <> 1 then
      raise exception 'mailboxes: workspace_id is required when there is not exactly one workspace';
    end if;
    select id into new.workspace_id from workspaces;
  end if;
  return new;
end
$fn$;
create trigger mailboxes_sole_workspace before insert on mailboxes for each row execute function _mailboxes_sole_workspace();

alter table sends rename column gmail_message_id to provider_message_id;
alter table sends rename column thread_id to provider_thread_id;
alter index sends_thread rename to sends_provider_thread;

alter table replies add column provider_message_id text;
update replies set provider_message_id = gmail_message_id;
alter table replies alter column provider_message_id set not null;
create unique index replies_provider_message on replies (workspace_id, provider_message_id);
create function _replies_provider_ids() returns trigger language plpgsql as $fn$
begin
  if new.provider_message_id is null then new.provider_message_id := new.gmail_message_id; end if;
  if new.gmail_message_id is null or (tg_op = 'UPDATE' and new.provider_message_id is distinct from old.provider_message_id) then
    new.gmail_message_id := new.provider_message_id;
  end if;
  return new;
end
$fn$;
create trigger replies_provider_ids before insert or update on replies for each row execute function _replies_provider_ids();
select _bp26_allow_value('replies', 'replies_source_check', 'source', 'outlook_check', false);

-- The reply stop (F-S5-12, D162, GC-C1) now matches the provider thread; it keeps BP-07's
-- cancel of every unsent step of the account's sequences (v19).
create or replace function _replies_stop_sends() returns trigger language plpgsql as $fn$
declare acc uuid;
begin
  if not new.is_auto_reply then
    update sends set status = 'cancelled', cancel_reason = 'reply'
     where workspace_id = new.workspace_id
       and status = 'queued'
       and ((provider_thread_id is not null and provider_thread_id = new.thread_id)
            or lower(recipient) = lower(new.from_address));
    acc := new.account_id;
    if acc is null and new.person_id is not null then
      select account_id into acc from people where id = new.person_id;
    end if;
    if acc is not null then
      update sequence_steps st set status = 'cancelled', cancel_reason = 'reply'
       where st.workspace_id = new.workspace_id
         and st.status in ('draft','ready','approved','scheduled','preflight','blocked','to_paste','pasted')
         and st.sequence_id in (select s.id from sequences s where s.account_id = acc);
    end if;
  end if;
  return new;
end
$fn$;

alter table reply_checks drop constraint reply_checks_kind_check;
alter table reply_checks add constraint reply_checks_kind_check check (kind in ('gmail','manual','outlook'));
alter table reply_checks drop constraint reply_checks_check;
alter table reply_checks add constraint reply_checks_check check (kind not in ('gmail','outlook') or mailbox_id is not null);
alter table reply_checks add column delta_link text
  check (delta_link is null or (kind = 'outlook' and delta_link ~ '^https://graph[.]microsoft[.]com/' and length(delta_link) <= 4000));
alter table reply_checks add column folder text check (folder is null or folder in ('inbox','junkemail'));
create unique index reply_checks_outlook on reply_checks (mailbox_id, folder) where kind = 'outlook';

create function _reply_checks_workspace() returns trigger language plpgsql as $fn$
begin
  if new.workspace_id is null and new.mailbox_id is not null then
    select workspace_id into new.workspace_id from mailboxes where id = new.mailbox_id;
  end if;
  return new;
end
$fn$;
create trigger reply_checks_workspace before insert on reply_checks for each row execute function _reply_checks_workspace();
drop function _bp26_allow_value(text, text, text, text, boolean);
`;

// v55 (BP-17, D522, DATA_MODEL §3d/§4): meeting kits (agent 11), the after-call outcome card and
// deals. A confirmed outcome needs a next step with its date or a close reason; a re-sync never
// overwrites a confirmed or founder-edited field (code, outcome.ts). The account guard for
// meeting -> opportunity / lost (D169, D520) is patched into the live guard function in place.
const MEETING_KITS_V55 = `
create table meeting_kits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid not null references meetings(id) on delete restrict,
  stage text not null check (stage in ('discovery','demo')),
  kind text not null check (kind in ('discovery','demo')),
  company_stage text not null check (company_stage in ('pre_seed','seed','series_a_plus')),
  kit_version integer not null check (kit_version >= 1),
  content jsonb not null,
  partial boolean not null default false,
  built_at timestamptz not null default now(),
  unique (meeting_id, kit_version)
);
create index meeting_kits_meeting on meeting_kits (workspace_id, meeting_id, kit_version desc);

create table meeting_outcomes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid not null references meetings(id) on delete restrict,
  prefill jsonb not null default '{}',
  notes text,
  confirmed boolean not null default false,
  confirmed_by uuid,
  confirmed_at timestamptz,
  stage_reached text check (stage_reached is null or stage_reached in ('discovery','demo','evaluation','proposal')),
  qualification jsonb not null default '{}',
  qualified boolean not null default false,
  next_step text,
  next_step_date date,
  objections text[] not null default '{}',
  ladder_rung text check (ladder_rung is null or ladder_rung in ('none','user_call','intro','artifact','design_partner','paid_pilot')),
  close_reason text check (close_reason is null or close_reason in ('no_budget','no_need','bad_timing','chose_other','no_decision','not_a_fit','other')),
  amount_est numeric check (amount_est is null or amount_est >= 0),
  close_date date,
  edited_fields text[] not null default '{}',
  edit_history jsonb not null default '[]',
  kit_version integer,
  followup_draft text,
  followup_status text check (followup_status is null or followup_status in ('awaiting_review','approved','dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id),
  check (not confirmed or close_reason is not null or (next_step is not null and btrim(next_step) <> '' and next_step_date is not null))
);

create table deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  meeting_id uuid references meetings(id) on delete restrict,
  stage text not null check (stage in ('discovery','qualified','evaluation','proposal','won','lost')),
  amount_est numeric check (amount_est is null or amount_est >= 0),
  close_date date,
  close_date_changes integer not null default 0 check (close_date_changes >= 0),
  lost_reason text,
  owner_user_id uuid,
  last_activity_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (stage <> 'lost' or lost_reason is not null)
);
create unique index deals_one_open_per_account on deals (account_id) where stage not in ('won','lost');
create index deals_ws on deals (workspace_id, stage);

alter table meetings add column prep_digest_at timestamptz;
alter table meetings add column prep_alert_at timestamptz;

create function _bp17_touch() returns trigger language plpgsql as $fn$
begin
  new.updated_at := now();
  return new;
end $fn$;
create trigger meeting_outcomes_touch before update on meeting_outcomes for each row execute function _bp17_touch();
create trigger deals_touch before update on deals for each row execute function _bp17_touch();

-- D169, D520 guard for meeting -> opportunity / lost, patched into the live function in place.
do $patch$
declare
  src text;
  marker constant text := 'when old.status = ''meeting'' and new.status in (''opportunity'',''lost'') then ''BP-17 (outcome confirmed)''';
  guard constant text := '  if old.status = ''meeting'' and new.status = ''opportunity'' then
    if not exists (select 1 from meeting_outcomes o join meetings m on m.id = o.meeting_id
                    where m.account_id = new.id and o.confirmed and o.qualified) then
      raise exception ''meeting to opportunity needs a confirmed qualified outcome (D520)'';
    end if;
    return new;
  end if;
  if old.status = ''meeting'' and new.status = ''lost'' then
    if new.status_reason is null or not exists (select 1 from meeting_outcomes o join meetings m on m.id = o.meeting_id
                    where m.account_id = new.id and o.confirmed and o.close_reason is not null) then
      raise exception ''meeting to lost needs a confirmed outcome with a close reason (D520)'';
    end if;
    return new;
  end if;
  later := case';
begin
  src := pg_get_functiondef('_account_transition_guard'::regproc);
  if position(marker in src) = 0 then
    raise exception 'BP-17 guard patch: the waits-for-BP-17 line is missing from _account_transition_guard';
  end if;
  src := replace(src, marker, 'when false then null');
  src := replace(src, '  later := case', guard);
  execute src;
end
$patch$;
`;

// BP-27 (D600, D601, D607): kit-stage keys on meeting_kits, the founder's pick of the next
// meeting's kit stage, the decision time on deals, the enterprise/regulated flag, and the five
// tables of the kit and pipeline extras (objection log, win/loss records, ask-the-kit questions,
// stage-pattern flags, stage artifacts). No column holds a score (DATA_MODEL §1).
const KIT_PIPELINE_EXTRAS_V79 = `
alter table meeting_kits drop constraint meeting_kits_stage_check;
alter table meeting_kits drop constraint meeting_kits_kind_check;
alter table meeting_kits add constraint meeting_kits_stage_check check (stage in
  ('discovery','demo','technical_security','pilot','proposal','negotiation','procurement_legal','close','handoff'));
alter table meeting_kits alter column kind drop not null;
alter table meeting_kits add constraint meeting_kits_kind_check check (kind is null or kind = stage);
alter table meeting_kits alter column company_stage drop not null;
create function _bp27_kit_kind() returns trigger language plpgsql as $fn$
begin
  new.kind := coalesce(new.kind, new.stage);
  return new;
end $fn$;
create trigger meeting_kits_kind before insert on meeting_kits for each row execute function _bp27_kit_kind();

alter table meetings add column kit_stage text check (kit_stage is null or kit_stage in
  ('discovery','demo','technical_security','pilot','proposal','negotiation','procurement_legal','close','handoff'));

alter table workspaces add column if not exists regulated boolean not null default false;

-- The decision time (D605): set when a deal is won or lost; old decided deals take their last update.
alter table deals add column if not exists closed_at timestamptz;
update deals set closed_at = updated_at where stage in ('won','lost') and closed_at is null;
create function _bp27_deal_closed_at() returns trigger language plpgsql as $fn$
begin
  if new.stage in ('won','lost') and new.closed_at is null then new.closed_at := now(); end if;
  if new.stage not in ('won','lost') then new.closed_at := null; end if;
  return new;
end $fn$;
create trigger deals_closed_at before insert or update of stage on deals for each row execute function _bp27_deal_closed_at();

create table objections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid references accounts(id) on delete restrict,
  deal_id uuid references deals(id) on delete restrict,
  meeting_outcome_id uuid references meeting_outcomes(id) on delete restrict,
  text text not null check (length(btrim(text)) between 1 and 500),
  source text not null check (source in ('meeting_outcome','winloss')),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index objections_once on objections (workspace_id, deal_id, source, lower(btrim(text))) where deal_id is not null;
create index objections_ws on objections (workspace_id, created_at);

create table winloss_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  deal_id uuid not null unique references deals(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','answered','confirmed','skipped')),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  due_at timestamptz not null,
  answered_at timestamptz,
  confirmed_at timestamptz,
  skipped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table kit_questions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  kit_id uuid not null references meeting_kits(id) on delete restrict,
  question text not null check (length(btrim(question)) between 1 and 500),
  answer text,
  claim_ids uuid[] not null default '{}',
  unanswerable boolean not null default false,
  run_id uuid not null references agent_runs(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (unanswerable or cardinality(claim_ids) > 0)
);
create index kit_questions_kit on kit_questions (workspace_id, kit_id, created_at);

create table stage_pattern_flags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  pattern jsonb not null check (jsonb_typeof(pattern) = 'array'),
  deal_ids uuid[] not null,
  pattern_key text,
  status text not null default 'shown' check (status in ('shown','acted','dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index stage_pattern_flags_once on stage_pattern_flags (workspace_id, pattern_key) where pattern_key is not null;

create table kit_artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid not null references meetings(id) on delete restrict,
  kind text not null check (kind in ('mutual_action_plan','ai_perception','consent_script','lookalikes')),
  body text not null default '' check (length(body) <= 20000),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id, kind)
);
`;

const SEND_GATE_V34 = `
-- BP-12a (D450, D451): send counters, health events, pause flags, domain guards, the gate's columns.
create table send_counters (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('mailbox','domain')),
  scope_id text not null check (length(scope_id) between 1 and 253),
  day date not null,
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  unique (scope, scope_id, day)
);
create trigger send_counters_touch before update on send_counters for each row execute function _set_updated_at();

create table health_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  scope text not null check (scope in ('mailbox','domain','workspace')),
  scope_id text not null,
  metric text not null check (length(metric) between 1 and 100),
  value numeric,
  action text not null check (action in ('alert','pause','halt','resume')),
  created_at timestamptz not null default now()
);
create index health_events_scope on health_events (scope, scope_id, created_at desc);
create trigger health_events_no_delete before delete on health_events for each row execute function _no_delete();

-- A pause (health) restarts the mailbox's ramp at 10 (GC-B1: DATA_MODEL "A pause resets the ramp").
create function _health_events_reset_ramp() returns trigger language plpgsql as $fn$
begin
  if new.action = 'pause' and new.scope = 'mailbox' then
    update mailboxes set clean_days = 0, daily_cap = 10 where id::text = new.scope_id;
  elsif new.action = 'pause' and new.scope = 'domain' then
    update mailboxes set clean_days = 0, daily_cap = 10
     where lower(split_part(coalesce(from_address, address), '@', 2)) = lower(new.scope_id);
  end if;
  return new;
end $fn$;
create trigger health_events_reset_ramp after insert on health_events for each row execute function _health_events_reset_ramp();

alter table workspaces add column paused_at timestamptz;
alter table workspaces add column paused_reason text check (paused_reason is null or paused_reason in ('owner','health','kill'));

alter table mailboxes drop constraint mailboxes_paused_reason_check;
alter table mailboxes add constraint mailboxes_paused_reason_check
  check (paused_reason is null or paused_reason in ('needs_sign_in','admin_blocked','scope_missing','owner','health','kill'));
alter table mailboxes add column time_zone text check (time_zone is null or length(time_zone) between 1 and 64);

-- The cap can be lowered, never raised past the ramp (GC-B1, DATA_MODEL T rule).
create function _mailboxes_cap_within_ramp() returns trigger language plpgsql as $fn$
begin
  if new.daily_cap > least(30, 10 + 5 * (new.clean_days / 3)) then
    raise exception 'a daily cap can never be above the ramp (GC-B1)';
  end if;
  return new;
end $fn$;
create trigger mailboxes_cap_within_ramp before insert or update of daily_cap, clean_days on mailboxes
  for each row execute function _mailboxes_cap_within_ramp();

alter table sending_domains add column paused_at timestamptz;
alter table sending_domains add column halted_at timestamptz;
alter table sending_domains add column daily_cap integer not null default 30 check (daily_cap between 0 and 30);

-- GC-B4: a sequence is pinned to one mailbox. The blocked reason is the gate's plain words.
alter table sequences add column mailbox_id uuid references mailboxes(id) on delete restrict;
alter table sequence_steps add column blocked_reason text;
alter table sends add column domain_id uuid references sending_domains(id) on delete restrict;
alter table sends add column reserved_at timestamptz;
`;

// BP-08 (D401, migration block 22-24): review_actions (DATA_MODEL §3c), one verdict per subject
// version (UI-07, UI-52), a skip needs its reason; shortcut on/off and the edit-rate nudge's seen
// flag in user_settings (key_remaps exists since v11, D400). subject_id has no foreign key: a
// verdict can be on a sequence step, a reply or a brief.
const REVIEW_QUEUE_V22 = `
create table review_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  subject_type text not null default 'step' check (subject_type in ('step', 'reply', 'brief', 'linkedin')),
  subject_id uuid not null,
  subject_version integer not null check (subject_version >= 1),
  verdict text not null check (verdict in ('approve', 'edit', 'skip', 'later', 'reject')),
  reason_code text check (reason_code in ('wrong_fit', 'bad_timing', 'already_talking', 'other')),
  edit_diff jsonb,
  seconds integer check (seconds is null or seconds >= 0),
  opened_evidence boolean not null default false,
  actor_id uuid,
  created_at timestamptz not null default now(),
  constraint review_actions_skip_reason check (verdict <> 'skip' or reason_code is not null),
  constraint review_actions_one_verdict unique (subject_id, subject_version)
);
create index review_actions_ws_created on review_actions (workspace_id, created_at);
alter table user_settings add column shortcuts_enabled boolean not null default true;
alter table user_settings add column nudge_seen_until timestamptz;
`;

// BP-09 (D410-D419, migration block 25-27): Owner approval. approvals (DATA_MODEL §3c) are written
// only inside the approval functions after approval_gate() checked the Owner's click and Google
// session (GC-A1, GC-A6); a content change voids the live approval and blocks the unsent steps
// (GC-A2); bulk_batches hold the Approve-all summary; notifications_outbox reaches only the
// founder (D116). The account guard gains its awaiting_owner <-> approved branches.
const APPROVALS_V25 = `
alter table workspaces add column if not exists regulated boolean not null default false;
-- Opening an unusual item's evidence is recorded before any verdict (DECK.evidence.open, D412).
alter table review_actions alter column verdict drop not null;
-- The sequence version a body edit produced, so a stale tab can show the diff (UI-51).
alter table message_bodies add column seq_version integer;

create table bulk_batches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft','confirmed','cancelled')),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  held_back jsonb not null default '[]'::jsonb check (jsonb_typeof(held_back) = 'array'),
  approver_id uuid,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bulk_batches_ws on bulk_batches (workspace_id, created_at);
create trigger bulk_batches_touch before update on bulk_batches for each row execute function _set_updated_at();

create table approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  subject_type text not null check (subject_type in ('sequence','reply')),
  subject_id uuid not null,
  subject_version integer not null check (subject_version >= 1),
  approver_id uuid,
  method text not null check (method in ('single','bulk')),
  bulk_batch_id uuid references bulk_batches(id) on delete restrict,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  rule_version text not null,
  undone_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  -- GC-A3: a reply approval is always single, never in a batch.
  constraint approvals_reply_single check (subject_type <> 'reply' or (method = 'single' and bulk_batch_id is null)),
  constraint approvals_bulk_batch check ((method = 'bulk') = (bulk_batch_id is not null)),
  constraint approvals_void_reason check (undone_at is null or void_reason is not null)
);
create unique index approvals_live_content on approvals (subject_type, subject_id, content_hash) where undone_at is null;
-- One live approval per subject (DB-35: two tabs at once make exactly one).
create unique index approvals_live_subject on approvals (subject_type, subject_id) where undone_at is null;
create index approvals_batch on approvals (bulk_batch_id) where bulk_batch_id is not null;

-- GC-A1/GC-A6: the gate every approval function calls first. Only a user (never a job or an
-- agent), acting through a click or a key, signed in with Google, as the workspace's active Owner.
create function approval_gate(p_ws uuid, p_actor_kind text, p_gesture text, p_signed_in boolean, p_role text) returns void
language plpgsql as $fn$
begin
  if p_actor_kind is distinct from 'user' then
    raise exception 'approval refused: % cannot approve (GC-A6)', coalesce(p_actor_kind, 'unknown');
  end if;
  if p_gesture is null or p_gesture not in ('click','key') then
    raise exception 'approval refused: needs the Owner''s click (GC-A1)';
  end if;
  if not coalesce(p_signed_in, false) then
    raise exception 'approval refused: the Owner must be signed in with Google in this browser (GC-A1)';
  end if;
  if p_role is distinct from 'owner'
     or not exists (select 1 from memberships where workspace_id = p_ws and role = 'owner' and status = 'active') then
    raise exception 'approval refused: only the workspace Owner approves (GC-A1)';
  end if;
  perform set_config('gtm.approval_gate', p_ws::text, true);
end $fn$;

create function _approvals_guard() returns trigger language plpgsql as $fn$
begin
  if tg_op = 'DELETE' then
    raise exception 'approvals are never deleted (DATA_MODEL §3c)';
  end if;
  if tg_op = 'INSERT' then
    if coalesce(current_setting('gtm.approval_gate', true), '') <> new.workspace_id::text then
      raise exception 'approvals are written only by approve_sequence/approve_bulk after the Owner gate (GC-A6)';
    end if;
    if new.undone_at is not null then
      raise exception 'a new approval starts live';
    end if;
    return new;
  end if;
  -- UPDATE: the one allowed change is voiding a live approval (undone_at + reason).
  if old.undone_at is not null or new.undone_at is null or new.void_reason is null
     or (to_jsonb(new) - 'undone_at' - 'void_reason') <> (to_jsonb(old) - 'undone_at' - 'void_reason') then
    raise exception 'an approval is never changed, only voided once (DATA_MODEL §3c)';
  end if;
  return new;
end $fn$;
create trigger approvals_guard before insert or update or delete on approvals
  for each row execute function _approvals_guard();

-- GC-A2 (T half): a change to a shown step's subject or body raises the sequence version, and on
-- an approved sequence voids the approval and blocks every unsent step until the Owner approves
-- the new version. A sequence still being written (status draft, no approval) is left alone.
create function _message_body_change() returns trigger language plpgsql as $fn$
declare st record; sq record; v integer; live boolean; acc uuid;
begin
  if new.step_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.subject is not distinct from old.subject and new.body is not distinct from old.body then
    return new;
  end if;
  select id, sequence_id, step_no into st from sequence_steps where id = new.step_id;
  select id, status, account_id into sq from sequences where id = st.sequence_id for update;
  live := exists (select 1 from approvals where subject_type = 'sequence' and subject_id = sq.id and undone_at is null);
  if sq.status = 'draft' and not live then
    return new;
  end if;
  update sequences set version = version + 1 where id = sq.id returning version into v;
  new.seq_version := v;
  if live then
    update approvals set undone_at = now(), void_reason = format('edit: step %s changed after approval', st.step_no)
     where subject_type = 'sequence' and subject_id = sq.id and undone_at is null;
    -- Every unsent step, including one in preflight or waiting to be pasted (GC-A2).
    update sequence_steps set status = 'blocked'
     where sequence_id = sq.id and status in ('draft','ready','approved','scheduled','preflight','to_paste');
    update sequences set status = 'ready' where id = sq.id and status = 'approved';
    if not exists (select 1 from sequence_steps where sequence_id = sq.id
                    and status in ('sending','sent','send_unknown','pasted','marked_sent')) then
      update accounts set status = 'awaiting_owner' where id = sq.account_id and status = 'approved';
    end if;
  end if;
  return new;
end $fn$;
create trigger message_bodies_change before insert or update of subject, body on message_bodies
  for each row execute function _message_body_change();

-- A sequence replaced by a new version (regenerate with a new shape), cancelled or ended takes its
-- live approval with it: the new version needs the Owner's approval (GC-A2, D104 Redraft).
create function _sequence_end_voids() returns trigger language plpgsql as $fn$
begin
  if new.status in ('superseded','cancelled','ended') and old.status not in ('superseded','cancelled','ended') then
    update approvals set undone_at = now(), void_reason = 'superseded: sequence ' || new.status
     where subject_type = 'sequence' and subject_id = new.id and undone_at is null;
    if not exists (select 1 from sequence_steps where sequence_id = new.id
                    and status in ('sending','sent','send_unknown','pasted','marked_sent')) then
      update accounts set status = 'awaiting_owner' where id = new.account_id and status = 'approved'
         and not exists (select 1 from approvals ap join sequences s on s.id = ap.subject_id
                          where ap.subject_type = 'sequence' and ap.undone_at is null and s.account_id = new.account_id);
    end if;
  end if;
  return null;
end $fn$;
create trigger sequences_end_voids after update of status on sequences
  for each row execute function _sequence_end_voids();

create table notifications_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  type text not null check (length(btrim(type)) between 1 and 64),
  channel text not null check (channel in ('in_app','browser','email_self')),
  recipient text check (recipient is null or length(recipient) <= 320),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  safety boolean not null default false,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (channel <> 'email_self' or recipient is not null)
);
create index notifications_outbox_unread on notifications_outbox (workspace_id, created_at) where read_at is null;

-- D116 as amended by D118: email-to-self never addresses a person in people.
create function _notifications_outbox_guard() returns trigger language plpgsql as $fn$
begin
  if new.recipient is not null and exists (select 1 from people where lower(email) = lower(btrim(new.recipient))) then
    raise exception 'a notification never goes to a person in people (D116)';
  end if;
  return new;
end $fn$;
create trigger notifications_outbox_guard before insert or update of recipient on notifications_outbox
  for each row execute function _notifications_outbox_guard();

-- BP-05a's account state machine, now with BP-09's approval branches (DATA_MODEL §4).
create or replace function _account_transition_guard() returns trigger language plpgsql as $fn$
declare
  f record;
  pre_send constant text[] := array['universe','watch','queued','awaiting_owner','approved'];
  later text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'universe' then
      raise exception 'a new account starts in universe (DATA_MODEL §4)';
    end if;
    return new;
  end if;
  if new.status = old.status then
    return new;
  end if;
  select met, required_met, required_total into f from account_fit where account_id = new.id;
  if new.status = 'parked' then
    if not (old.status = any(pre_send)) then
      raise exception 'only an account before sending can be parked';
    end if;
    if new.disqualifier is null or btrim(new.disqualifier) = '' then
      raise exception 'parked needs a disqualifier';
    end if;
    return new;
  end if;
  if new.status = 'suppressed' then
    if not (
      (new.domain_hash is not null and is_suppressed(null, new.domain_hash))
      or (exists (select 1 from people p where p.account_id = new.id)
          and not exists (select 1 from people p where p.account_id = new.id
                           and (p.email_hash is null or not is_suppressed(p.email_hash, new.domain_hash))))
    ) then
      raise exception 'suppressed needs every contact at the account to be suppressed';
    end if;
    return new;
  end if;
  if old.status = 'universe' and new.status = 'watch' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 5 then
      raise exception 'universe to watch needs the gates to pass and N of at least 5';
    end if;
    return new;
  end if;
  if old.status = 'watch' and new.status = 'queued' then
    if new.disqualifier is not null or coalesce(f.met, 0) < 7 or coalesce(f.required_met, 0) < coalesce(f.required_total, 0)
       or not step0_done(new.workspace_id) then
      raise exception 'watch to queued needs N of at least 7, the required criteria met and step 0 done';
    end if;
    return new;
  end if;
  if old.status in ('lost','in_sequence') and new.status = 'watch' then
    if new.domain_hash is not null and is_suppressed(null, new.domain_hash) then
      raise exception 'a suppressed account never returns to watch (GC-C5)';
    end if;
    if new.ended_at is null or new.trigger_at is null or new.trigger_at < new.ended_at + interval '90 days' then
      raise exception 'back to watch needs a new dated trigger at least 90 days after the end (GC-C5)';
    end if;
    return new;
  end if;
  if old.status = 'queued' and new.status = 'awaiting_owner' then
    if new.disqualifier is not null or cardinality(account_review_gaps(new.id)) > 0 then
      raise exception 'queued to awaiting_owner needs a sourced Why them and Why now and verified emails; gaps: %',
        array_to_string(account_review_gaps(new.id), ', ');
    end if;
    return new;
  end if;
  -- BP-09 (D410, GC-A1): approved only inside the approval functions with a live Owner approval.
  if old.status = 'awaiting_owner' and new.status = 'approved' then
    if coalesce(current_setting('gtm.approval_gate', true), '') <> new.workspace_id::text
       or not exists (select 1 from approvals ap join sequences s on s.id = ap.subject_id
                       where ap.subject_type = 'sequence' and ap.undone_at is null and s.account_id = new.id
                         and s.status not in ('ended','superseded','cancelled')) then
      raise exception 'awaiting_owner to approved needs a live Owner approval (GC-A1, D410)';
    end if;
    return new;
  end if;
  -- Back to awaiting_owner only once the approval is gone (Undo, an edit or a regenerate voided it)
  -- and before the first send (GC-A9).
  if old.status = 'approved' and new.status = 'awaiting_owner' then
    if exists (select 1 from approvals ap join sequences s on s.id = ap.subject_id
                where ap.subject_type = 'sequence' and ap.undone_at is null and s.account_id = new.id)
       or exists (select 1 from sequence_steps st join sequences s on s.id = st.sequence_id
                   where s.account_id = new.id and st.status in ('sending','sent','send_unknown','pasted','marked_sent')) then
      raise exception 'approved to awaiting_owner only by Undo before the first send, an edit or a regenerate (D410)';
    end if;
    return new;
  end if;
  later := case
    when old.status = 'approved' and new.status = 'in_sequence' then 'BP-12b (first step sent)'
    when old.status = 'in_sequence' and new.status = 'replied' then 'BP-15 (reply captured)'
    when old.status in ('replied','in_sequence') and new.status = 'meeting' then 'BP-16 (meeting booked)'
    when old.status = 'meeting' and new.status in ('opportunity','lost') then 'BP-17 (outcome confirmed)'
    when old.status = 'opportunity' and new.status in ('won','lost') then 'BP-18 (close with a reason)'
    else null end;
  if later is not null then
    raise exception 'account % to % waits for its guard in %', old.status, new.status, later;
  end if;
  raise exception 'account % to % is not an allowed transition (DATA_MODEL §4)', old.status, new.status;
end $fn$;
`;

// BP-10 (D430-D439, migration block 28-30): the first-value run record. The accounts and their
// preview drafts live in accounts / sequences (draft) like any other; this row keeps what the run
// read, could not read and searched for, so Today can show it again after a reload.
const FIRST_VALUE_V28 = `
create table first_value_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  site_url text not null check (site_url ~ '^https?://'),
  stage text not null check (stage in ('pre_seed','seed','series_a_plus')),
  accounts jsonb not null default '[]'::jsonb check (jsonb_typeof(accounts) = 'array'),
  read jsonb not null default '[]'::jsonb check (jsonb_typeof(read) = 'array'),
  could_not_read jsonb not null default '[]'::jsonb check (jsonb_typeof(could_not_read) = 'array'),
  tried jsonb not null default '[]'::jsonb check (jsonb_typeof(tried) = 'array'),
  message text,
  created_at timestamptz not null default now()
);
create index first_value_runs_ws on first_value_runs (workspace_id, created_at);
`;

/**
 * BP-13b (D482): every backup attempt is a row from the start, so a tab closed mid-upload leaves
 * a `pending` row that blocks sending until a new backup verifies (DB-112), and a failed attempt
 * keeps its reason so the header can say what to do (DB-113, DB-111). Rows written before this
 * version are already verified or failed: they get their status from verified_at.
 */
const BACKUP_ATTEMPTS_V43 = `
alter table backups add column status text not null default 'verified'
  check (status in ('pending', 'verified', 'failed'));
alter table backups add column failure_code text;
update backups set status = case when verified_at is null then 'failed' else 'verified' end;
alter table backups alter column status set default 'pending';
`;

const LATER_DATA_V88 = `
alter table sources drop constraint if exists sources_provenance_check;
alter table sources add constraint sources_provenance_check
  check (provenance in ('user', 'search', 'qx_followable', 'founder_input') or provenance ~ '^vendor:[a-z0-9_-]{1,40}$');

create table enrichment_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete restrict,
  vendor_id text not null check (vendor_id ~ '^[a-z0-9_-]{1,40}$'),
  kind text not null default 'company' check (kind in ('company')),
  outcome text not null check (outcome in ('ok', 'key_rejected', 'failed')),
  ran_at timestamptz not null default now(),
  unique (account_id, vendor_id, kind)
);

alter table workspaces add column recording_enabled boolean not null default false;

create table call_consents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid not null references meetings(id) on delete cascade,
  confirmed_at timestamptz not null,
  script_version integer not null check (script_version >= 1),
  unique (meeting_id)
);

create table meeting_recordings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid not null references meetings(id) on delete cascade,
  kind text not null check (kind in ('transcript', 'media')),
  name text not null check (length(btrim(name)) between 1 and 200),
  size bigint not null check (size >= 0 and size <= 524288000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_key text not null unique,
  stored_at timestamptz not null,
  consent_id uuid not null references call_consents(id) on delete cascade,
  check (kind <> 'transcript' or size <= 2097152)
);
create index meeting_recordings_meeting on meeting_recordings (meeting_id);

create table rehearsal_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  account_id uuid not null references accounts(id) on delete cascade,
  meeting_id uuid references meetings(id) on delete cascade,
  kit_version integer not null check (kit_version >= 0),
  started_at timestamptz not null,
  finished_at timestamptz
);

create table rehearsal_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references rehearsal_sessions(id) on delete cascade,
  speaker text not null check (speaker in ('founder', 'buyer')),
  text text not null check (length(text) <= 4000),
  kit_item_id text,
  created_at timestamptz not null default now()
);
create index rehearsal_turns_session on rehearsal_turns (session_id, created_at);
`;

// v58 (BP-18, D530, DATA_MODEL §3d/§4): the pipeline board reads `deals` (BP-17). A closed deal keeps
// its reason (won or lost); the board's indexes; and the D169 guard for opportunity -> won / lost
// (a closed deal with a reason) patched into the live guard function in place.
const PIPELINE_V58 = `
alter table deals add column close_reason text;
alter table deals add column closed_at timestamptz;
update deals set close_reason = lost_reason where stage = 'lost' and close_reason is null;
alter table deals add constraint deals_closed_has_reason check (stage not in ('won','lost') or coalesce(close_reason, lost_reason) is not null);
create index deals_ws_activity on deals (workspace_id, last_activity_at);

do $patch$
declare
  src text;
  marker constant text := 'when old.status = ''opportunity'' and new.status in (''won'',''lost'') then ''BP-18 (close with a reason)''';
  guard constant text := '  if old.status = ''opportunity'' and new.status in (''won'',''lost'') then
    if new.status_reason is null or not exists (select 1 from deals d where d.account_id = new.id and d.stage = new.status and coalesce(d.close_reason, d.lost_reason) is not null) then
      raise exception ''opportunity to % needs a closed deal with a reason (D169)'', new.status;
    end if;
    return new;
  end if;
  later := case';
begin
  src := pg_get_functiondef('_account_transition_guard'::regproc);
  if position(marker in src) = 0 then
    raise exception 'BP-18 guard patch: the waits-for-BP-18 line is missing from _account_transition_guard';
  end if;
  src := replace(src, marker, 'when false then null');
  src := replace(src, '  later := case', guard);
  execute src;
end
$patch$;
`;

// BP-28 (D610, D612, D613, D615, D616): improvement proposals and the append-only config
// changelog. agent_configs gains the versioned config parts DATA_MODEL §3e lists but BP-04b did
// not create (prompts, query templates, research order, skeletons, kit template); a new version
// is always a new row, never an edit.
const PROPOSALS_V82 = `
alter table agent_configs add column if not exists prompts jsonb not null default '{}'::jsonb;
alter table agent_configs add column if not exists query_templates jsonb not null default '{}'::jsonb;
alter table agent_configs add column if not exists research_order jsonb not null default '[]'::jsonb;
alter table agent_configs add column if not exists skeletons jsonb not null default '{}'::jsonb;
alter table agent_configs add column if not exists kit_template jsonb not null default '{}'::jsonb;

create table proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  bucket text not null check (bucket in ('features','processes','research_methods','audits','front_back_end')),
  cycle text not null check (cycle ~ '^[0-9]{4}-W[0-9]{2}$'),
  title text not null default '' check (length(title) <= 200),
  diff jsonb not null check (jsonb_typeof(diff) = 'array'),
  evidence_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_refs) = 'array'),
  status text not null default 'proposed'
    check (status in ('proposed','approved','declined','canary','kept','rolled_back','expired')),
  config_key text check (config_key is null or config_key ~ '^[a-z][a-z0-9_]{0,40}$'),
  stage text check (stage is null or stage in ('pre_seed','seed','series_a_plus')),
  from_version integer check (from_version is null or from_version >= 1),
  to_version integer check (to_version is null or to_version >= 2),
  regression_run_id text,
  proposed_by text not null default 'agent:improver',
  proposed_at timestamptz not null default now(),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, bucket, cycle),
  -- D612: features and front/back-end proposals are ideas: no config key, never applied.
  check ((bucket in ('features','front_back_end')) = (config_key is null)),
  check (config_key is not null or status in ('proposed','declined','expired'))
);
-- D613: at most one active canary per config key.
create unique index proposals_one_canary on proposals (workspace_id, config_key) where status = 'canary';
create index proposals_ws_status on proposals (workspace_id, status);

create table config_changelog (
  id uuid primary key default gen_random_uuid(),
  seq bigserial not null,
  workspace_id uuid not null references workspaces(id) on delete restrict,
  stage text check (stage is null or stage in ('pre_seed','seed','series_a_plus')),
  version integer not null check (version >= 1),
  config_key text not null,
  kind text not null default 'apply' check (kind in ('apply','rollback','keep','undo')),
  proposal_id uuid references proposals(id) on delete restrict,
  lesson_id uuid,
  reason text not null check (length(reason) between 1 and 300),
  at timestamptz not null default now(),
  -- D615: each row names exactly one of a proposal or a lesson.
  check (num_nonnulls(proposal_id, lesson_id) = 1)
);
create index config_changelog_ws on config_changelog (workspace_id, seq desc);

create or replace function _config_changelog_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'check_violation';
end $$;
create trigger config_changelog_append_only before update or delete on config_changelog
  for each row execute function _config_changelog_append_only();
`;

// BP-28 follow-up (D217): DATA_MODEL §3e says message_bodies carry config_version, but BP-07 did
// not add it. A body records the stage config version it was drafted under, so Today's draft card
// can show BP-28's "What changed" badge (F-S7-07). Null for bodies written before this column.
const BODY_CONFIG_VERSION_V83 = `
alter table message_bodies add column config_version integer check (config_version is null or config_version >= 1);
`;

// v77 (BP-26 part 2, D599): a no-show follow-up offers 2 new times as a draft for approval
// (tasks.draft_id, D595), but a missed meeting has no reply to answer. Such a draft belongs to its
// task: reply_id may be null only for a draft a task owns (it is reached through tasks.draft_id).
const TASK_DRAFTS_V77 = `
alter table reply_drafts alter column reply_id drop not null;
alter table reply_drafts add column person_id uuid references people(id) on delete cascade;
alter table reply_drafts add constraint reply_drafts_reply_or_person check (reply_id is not null or person_id is not null);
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
  { version: 9, name: "0009_qx_signals", sql: QX_SIGNALS_V9 },
  { version: 10, name: "0010_setup_profile", sql: SETUP_PROFILE_V10 },
  { version: 11, name: "0011_stage_defaults", sql: STAGE_DEFAULTS_V11 },
  { version: 12, name: "0012_research_engine", sql: RESEARCH_ENGINE_V12 },
  { version: 37, name: "0037_scheduler", sql: SCHEDULER_V37 },
  { version: 46, name: "0046_linkedin_helper", sql: LINKEDIN_V46 },
  { version: 49, name: "0049_replies", sql: REPLIES_V49 },
  { version: 16, name: "0016_account_page", sql: ACCOUNT_PAGE_V16 },
  { version: 19, name: "0019_drafting", sql: DRAFTING_V19 },
  { version: 31, name: "0031_outreach_compliance", sql: OUTREACH_COMPLIANCE_V31 },
  { version: 52, name: "0052_booking", sql: BOOKING_V52 },
  { version: 40, name: "0040_suppression_bounces", sql: SUPPRESSION_V40 },
  { version: 94, name: "0094_shared_workspaces", sql: SHARED_V94 },
  { version: 97, name: "0097_agency", sql: AGENCY_V97 },
  { version: 55, name: "0055_meeting_kits", sql: MEETING_KITS_V55 },
  { version: 61, name: "0061_learning", sql: LEARNING_V61 },
  { version: 62, name: "0062_sequence_arms", sql: SEQUENCE_ARMS_V62 },
  { version: 82, name: "0082_proposals", sql: PROPOSALS_V82 },
  { version: 83, name: "0083_body_config_version", sql: BODY_CONFIG_VERSION_V83 },
  { version: 58, name: "0058_pipeline", sql: PIPELINE_V58 },
  { version: 64, name: "0064_judge_reports", sql: JUDGE_REPORTS_V64 },
  { version: 34, name: "0034_send_gate", sql: SEND_GATE_V34 },
  { version: 22, name: "0022_review_queue", sql: REVIEW_QUEUE_V22 },
  { version: 25, name: "0025_approvals", sql: APPROVALS_V25 },
  { version: 28, name: "0028_first_value", sql: FIRST_VALUE_V28 },
  { version: 43, name: "0043_backup_attempts", sql: BACKUP_ATTEMPTS_V43 },
  { version: 67, name: "0067_notify_rights", sql: NOTIFY_RIGHTS_V67 },
  { version: 68, name: "0068_pepper_adopt", sql: PEPPER_ADOPT_V68 },
  { version: 69, name: "0069_snapshot_erase", sql: SNAPSHOT_ERASE_V69 },
  { version: 74, name: "0074_disconfirm", sql: DISCONFIRM_V74 },
  { version: 85, name: "0085_extras", sql: EXTRAS_V85 },
  { version: 88, name: "0088_later_data", sql: LATER_DATA_V88 },
  { version: 76, name: "0076_sending_extras", sql: SENDING_EXTRAS_V76 },
  { version: 77, name: "0077_task_drafts", sql: TASK_DRAFTS_V77 },
  { version: 79, name: "0079_kit_pipeline_extras", sql: KIT_PIPELINE_EXTRAS_V79 },
  { version: 73, name: "0073_research_extras", sql: RESEARCH_EXTRAS_V73 },
];
