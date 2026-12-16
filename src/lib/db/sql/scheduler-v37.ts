// BP-12b migration v37 (block v37–v39, D203): recipient time zones (IANA only, refused at write:
// DB-67, D461), the plain reason a step waits (blocked_reason, JOB-44, UI-15), and the Account
// guard approved → in_sequence that fires exactly once when the account's first step reaches
// `sent` (email) or `marked_sent` (LinkedIn) (DATA_MODEL §4, D169, D460).
// The guard is added by patching the INSTALLED _account_transition_guard() text (whatever earlier
// prompts made it), so this migration composes with BP-09's and later prompts' guard changes.
export const SCHEDULER_V37 = `
create function is_iana_zone(z text) returns boolean language plpgsql immutable as $fn$
begin
  if z is null then return true; end if;
  if z !~ '^(UTC|[A-Z][A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2})$' then return false; end if;
  perform now() at time zone z;
  return true;
exception when others then
  return false;
end $fn$;

alter table people add column time_zone text check (is_iana_zone(time_zone));
alter table accounts add column hq_time_zone text check (is_iana_zone(hq_time_zone));
-- D463: sequences and sequence_steps come from BP-07 (v19-v21). A fresh database applies those
-- first, so this part always runs once BP-07 is present; before BP-07 merges it is skipped (no
-- sequences can exist then, and approved -> in_sequence stays refused by the placeholder guard).
do $seq$
declare d text; n text;
begin
  if to_regclass('public.sequence_steps') is null or to_regclass('public.sequences') is null then
    return;
  end if;
  -- BP-12a (v34) may already have added blocked_reason (no length check); add it only if missing,
  -- then the 500-character limit either way.
  execute $q$ alter table sequence_steps add column if not exists blocked_reason text $q$;
  execute $q$ alter table sequence_steps add constraint sequence_steps_blocked_reason_len check (blocked_reason is null or length(blocked_reason) <= 500) $q$;

  -- True once any step of the account's sequences has gone out (email sent or LinkedIn marked sent).
  execute $q$ create function account_first_step_out(p_account uuid) returns boolean language sql stable as $fn$
  select exists (select 1 from sequence_steps s join sequences q on q.id = s.sequence_id
                  where q.account_id = p_account and s.status in ('sent','marked_sent'));
$fn$ $q$;

  d := pg_get_functiondef('_account_transition_guard'::regproc);
  n := replace(d, $r$when old.status = 'approved' and new.status = 'in_sequence' then 'BP-12b (first step sent)'$r$, '');
  if n = d then raise exception 'BP-12b guard patch: the approved to in_sequence placeholder was not found'; end if;
  d := n;
  n := replace(d, 'later := case', $r$if old.status = 'approved' and new.status = 'in_sequence' then
    if not account_first_step_out(new.id) then
      raise exception 'approved to in_sequence needs the first step sent or marked sent (DATA_MODEL §4)';
    end if;
    return new;
  end if;
  later := case$r$);
  if n = d then raise exception 'BP-12b guard patch: the later-guards list was not found'; end if;
  execute n;
  -- Fires once: only an account still 'approved' moves, so later sends change nothing.
  execute $q$ create function _step_out_moves_account() returns trigger language plpgsql as $fn$
begin
  update accounts a set status = 'in_sequence', status_reason = 'first step sent'
    from sequences q
   where q.id = new.sequence_id and a.id = q.account_id and a.status = 'approved';
  return new;
end $fn$ $q$;
  execute $q$ create trigger sequence_steps_first_out after update of status on sequence_steps
  for each row when (new.status in ('sent','marked_sent') and old.status is distinct from new.status)
  execute function _step_out_moves_account() $q$;
end $seq$;
`;
