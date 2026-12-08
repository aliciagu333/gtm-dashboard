/**
 * BP-33 (D660-D663, D666): agency-managed client workspaces, sign-off shares and decisions,
 * compliance review switch and hidden reply categories. Sign-off shares hold no token or password:
 * the guest's access is a Drive permission on one file (D660).
 */
export const AGENCY_V97 = `
alter table workspaces
  add column agency_managed boolean not null default false,
  add column signoff_logged_at timestamptz,
  add column compliance_required boolean not null default false,
  add column hidden_reply_categories text[] not null default '{}'
    check (not (hidden_reply_categories && array['opt_out','unsubscribe','bounce']::text[]));

create table signoff_shares (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  file_id text not null unique check (length(file_id) between 1 and 200),
  guest_email text not null check (guest_email = lower(btrim(guest_email)) and position('@' in guest_email) > 1),
  items text[] not null check (cardinality(items) between 1 and 3 and items <@ array['icp','account_sample','message_angles']::text[]),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by text not null check (created_by in ('owner','admin')),
  last_seen_modified_ms bigint,
  created_at timestamptz not null default now()
);

create table signoff_decisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  share_id uuid not null references signoff_shares(id) on delete restrict,
  item text not null check (item in ('icp','account_sample','message_angles')),
  verdict text not null check (verdict in ('approve','reject')),
  note text not null default '' check (length(note) <= 500),
  recorded_by text not null check (recorded_by in ('guest','owner_on_behalf')),
  decided_at timestamptz not null default now()
);
create index signoff_decisions_share on signoff_decisions (share_id, item, decided_at);

create function _signoff_decisions_append_only() returns trigger language plpgsql as $fn$
begin
  raise exception 'signoff_decisions is append-only: % refused', tg_op using errcode = 'check_violation';
end $fn$;
create trigger signoff_decisions_append_only before update or delete on signoff_decisions
  for each row execute function _signoff_decisions_append_only();
`;
