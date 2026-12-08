// BP-14 migration v46 (block v46–v48, D203): the LinkedIn helper's log and settings.
// - linkedin_actions (DATA_MODEL §3c, LINKEDIN_HELPER "Log", D492): internal ids, the approved
//   message's SHA-256 hash, what happened (copied/opened/pasted/marked_sent/skipped), how
//   (copy_open/extension/manual), the extension version, the day's paste count and the consent
//   version/time. Never page content, profile fields, URNs, thread ids or the text itself.
//   Append-only: it is a log.
// - user_settings.li_notice_version (BP-04b already has li_notice_accepted_at and li_daily_cap
//   0–30 default 15, D174): consent always carries its notice version.
// - replies.source gains 'founder_input' for a LinkedIn reply the founder pastes ("They replied",
//   D490). The check is rebuilt from the installed one, so values an earlier prompt added stay.
// References BP-07's sequence_steps when present (merge gate in docs/build_queue.json, D493).
export const LINKEDIN_V46 = `
create table linkedin_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  step_id uuid not null,
  person_id uuid references people(id) on delete restrict,
  message_hash text not null check (message_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (action in ('copied','opened','pasted','marked_sent','skipped')),
  method text not null check (method in ('copy_open','extension','manual')),
  extension_version text check (extension_version is null or extension_version ~ '^[0-9][0-9.]{0,30}$'),
  daily_count integer check (daily_count is null or daily_count between 0 and 30),
  consent_version text check (consent_version is null or length(consent_version) <= 40),
  consent_at timestamptz,
  created_at timestamptz not null default now()
);
-- The step foreign key needs BP-07's sequence_steps. BP-07 merges first (merge gate), so on main
-- it always exists; a branch database without it (pull-request CI before BP-07 lands) gets the
-- table without the key rather than failing every database open (D493).
do $do$
begin
  if to_regclass('sequence_steps') is not null then
    alter table linkedin_actions add constraint linkedin_actions_step_id_fkey
      foreign key (step_id) references sequence_steps(id) on delete restrict;
  end if;
end $do$;
create index linkedin_actions_step on linkedin_actions (step_id, created_at);
create index linkedin_actions_day on linkedin_actions (workspace_id, action, created_at);

create function _linkedin_actions_append_only() returns trigger language plpgsql as $fn$
begin
  raise exception 'linkedin_actions is a log: rows are never changed or deleted';
end $fn$;
create trigger linkedin_actions_append_only before update or delete on linkedin_actions
  for each row execute function _linkedin_actions_append_only();

alter table user_settings add column li_notice_version text check (li_notice_version is null or length(li_notice_version) <= 40);
alter table user_settings add constraint user_settings_li_consent_version
  check (li_notice_accepted_at is null or li_notice_version is not null);

do $do$
declare d text; vals text[];
begin
  select pg_get_constraintdef(c.oid) into d from pg_constraint c
   where c.conrelid = 'replies'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ~ '\\msource\\M'
   limit 1;
  select coalesce(array_agg(m[1]), array[]::text[]) into vals from regexp_matches(coalesce(d, ''), '''([a-z_]+)''', 'g') as m;
  if not ('founder_input' = any(vals)) then
    vals := vals || 'founder_input'::text;
  end if;
  execute (select 'alter table replies drop constraint ' || quote_ident(c.conname) from pg_constraint c
            where c.conrelid = 'replies'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ~ '\\msource\\M' limit 1);
  execute format('alter table replies add constraint replies_source_check check (source = any (%L::text[]))', vals);
end $do$;
`;
