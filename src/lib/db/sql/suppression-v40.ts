/**
 * v40 (BP-13, D470, DATA_MODEL §3): bounces on the send row. bounce_kind is hard or soft only
 * (EM-47's policy/delayed kinds map to these or to none); bounced_at is when the bounce was read.
 * people.email_status already allows 'invalid' (BP-05a) and settings_local.restore_hold is a
 * key-value row (no schema change).
 */
export const SUPPRESSION_V40 = `
alter table sends add column if not exists bounce_kind text check (bounce_kind is null or bounce_kind in ('hard','soft'));
alter table sends add column if not exists bounced_at timestamptz;
create index if not exists sends_bounced on sends (mailbox_id, bounced_at) where bounced_at is not null;

-- ===== BP-13 opt-out block (GC-D3, GC-D4, GC-C4): the database refuses a step for a suppressed
-- person, and an opt-out label on a reply adds a suppression in the same transaction. =====

-- The same HMAC-SHA-256 as src/lib/suppression/hash.ts (key = the founder's pepper as bytes),
-- so the database can compare a person's address with suppression_global by itself.
create or replace function _hmac_sha256_hex(p_key_hex text, p_msg text) returns text language plpgsql immutable as $fn$
declare k bytea := decode(p_key_hex, 'hex'); ipad bytea; opad bytea; i int;
begin
  if length(k) > 64 then k := sha256(k); end if;
  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  ipad := k; opad := k;
  for i in 0..63 loop
    ipad := set_byte(ipad, i, get_byte(k, i) # 54);
    opad := set_byte(opad, i, get_byte(k, i) # 92);
  end loop;
  return encode(sha256(opad || sha256(ipad || convert_to(p_msg, 'UTF8'))), 'hex');
end $fn$;

create or replace function _pepper_hash(p_value text) returns text language sql stable as $fn$
  select _hmac_sha256_hex(pepper, p_value) from founder_pepper where id
$fn$;

-- An address is suppressed by its own row, or by a domain row for its domain or any parent of it
-- (a domain row holds the registrable domain, always a suffix of the address's domain).
create or replace function _email_suppressed(p_email text) returns boolean language plpgsql stable as $fn$
declare e text := lower(btrim(coalesce(p_email, ''))); d text; parts text[]; i int;
begin
  if e = '' or position('@' in e) = 0 then return false; end if;
  if is_suppressed(_pepper_hash(e), null) then return true; end if;
  d := split_part(e, '@', 2);
  parts := string_to_array(d, '.');
  for i in 1..greatest(coalesce(array_length(parts, 1), 0) - 1, 0) loop
    if is_suppressed(null, _pepper_hash(array_to_string(parts[i:], '.'))) then return true; end if;
  end loop;
  return false;
end $fn$;

-- GC-D3: a step (any channel, any status) for an opted-out or suppressed person, or for a person on
-- this workspace's do-not-contact list (GC-C4), cannot be inserted.
create or replace function _sequence_steps_suppression_guard() returns trigger language plpgsql as $fn$
declare em text; acc_hash text;
begin
  if new.person_id is not null then
    if exists (select 1 from opt_out_events where person_id = new.person_id) then
      raise exception 'this person opted out: no step can be added (GC-D3)';
    end if;
    if exists (select 1 from workspace_dnc where workspace_id = new.workspace_id and person_id = new.person_id) then
      raise exception 'this person is on the do-not-contact list: no step can be added (GC-C4)';
    end if;
    select email into em from people where id = new.person_id;
    if _email_suppressed(em) then
      raise exception 'this address is suppressed: no step can be added (GC-D3)';
    end if;
  end if;
  select a.domain_hash into acc_hash from sequences s join accounts a on a.id = s.account_id where s.id = new.sequence_id;
  if acc_hash is not null and is_suppressed(null, acc_hash) then
    raise exception 'this company is suppressed: no step can be added (GC-D3)';
  end if;
  return new;
end $fn$;
drop trigger if exists sequence_steps_suppression_guard on sequence_steps;
create trigger sequence_steps_suppression_guard before insert on sequence_steps
  for each row execute function _sequence_steps_suppression_guard();

-- GC-D4 / AI-33: a reply labelled (or re-labelled) unsubscribe or not_interested, by code, model
-- or Owner, adds a suppression at once and cancels everything unsent to that address. A label can
-- add a suppression, never remove one (suppression_global refuses update and delete).
create or replace function _replies_optout_label() returns trigger language plpgsql as $fn$
declare em text; pids uuid[];
begin
  if new.intent is null or new.intent not in ('unsubscribe','not_interested') then return new; end if;
  if tg_op = 'UPDATE' and old.intent is not distinct from new.intent then return new; end if;
  if new.person_id is not null then
    select lower(btrim(email)) into em from people where id = new.person_id;
  end if;
  em := coalesce(nullif(em, ''), nullif(lower(btrim(new.from_address)), ''));
  if em is null or position('@' in em) = 0 then
    if new.person_id is null then return new; end if;
    pids := array[new.person_id];
  else
    insert into suppression_global (email_hash, domain_hash, reason)
      values (_pepper_hash(em), _pepper_hash(split_part(em, '@', 2)),
              case new.intent when 'unsubscribe' then 'reply_opt_out' else 'not_interested' end)
      on conflict do nothing;
    select coalesce(array_agg(id), array[]::uuid[]) into pids from people where lower(btrim(email)) = em;
    if new.person_id is not null and not (new.person_id = any(pids)) then pids := pids || new.person_id; end if;
    update sends set status = 'cancelled', cancel_reason = 'opt_out'
     where status = 'queued' and (lower(btrim(recipient)) = em or person_id = any(pids));
  end if;
  update sequence_steps set status = 'cancelled', cancel_reason = 'opt_out'
   where person_id = any(pids)
     and status in ('draft','ready','approved','scheduled','preflight','blocked','to_paste','pasted');
  if new.person_id is not null and not exists (select 1 from opt_out_events where person_id = new.person_id) then
    insert into opt_out_events (workspace_id, person_id, source, reply_id, received_at)
      values (new.workspace_id, new.person_id, 'reply', new.id, coalesce(new.received_at, now()))
      on conflict do nothing;
  end if;
  perform audit_append(new.workspace_id::text, 'system', null, 'suppression.add', new.id::text,
    jsonb_build_object('reason', case new.intent when 'unsubscribe' then 'reply_opt_out' else 'not_interested' end, 'source', 'reply_label'));
  return new;
end $fn$;
drop trigger if exists replies_optout_label on replies;
create trigger replies_optout_label after insert or update of intent on replies
  for each row execute function _replies_optout_label();

-- DB-25 / GC-D4: TRUNCATE skips row triggers, so the opt-out records refuse it by statement trigger.
create or replace function _no_truncate() returns trigger language plpgsql as $fn$
begin
  raise exception '% is never emptied (GC-D4, DB-25)', tg_table_name;
end $fn$;
drop trigger if exists suppression_global_no_truncate on suppression_global;
create trigger suppression_global_no_truncate before truncate on suppression_global
  for each statement execute function _no_truncate();
drop trigger if exists opt_out_events_no_truncate on opt_out_events;
create trigger opt_out_events_no_truncate before truncate on opt_out_events
  for each statement execute function _no_truncate();
drop trigger if exists workspace_dnc_no_truncate on workspace_dnc;
create trigger workspace_dnc_no_truncate before truncate on workspace_dnc
  for each statement execute function _no_truncate();
-- ===== end BP-13 opt-out block =====

-- ===== BP-13 bounce block (GC-C3): a hard bounce marks the address invalid forever. =====
-- Once people.email_status is 'invalid' it never goes back (not to valid, unverified or
-- founder_confirmed), whoever writes it; another address means another contact (BOUNCE.suggest).
create or replace function _people_invalid_forever() returns trigger language plpgsql as $fn$
begin
  if old.email_status = 'invalid' and new.email_status is distinct from 'invalid' then
    raise exception 'an address that hard-bounced stays invalid (GC-C3)';
  end if;
  return new;
end $fn$;
drop trigger if exists people_invalid_forever on people;
create trigger people_invalid_forever before update on people
  for each row execute function _people_invalid_forever();
-- ===== end BP-13 bounce block =====
`;
