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

export const MIGRATIONS: Migration[] = [
  { version: 1, name: "0001_core", sql: CORE_V1 },
  { version: 2, name: "0002_backups_devices", sql: BACKUPS_DEVICES_V2 },
];
