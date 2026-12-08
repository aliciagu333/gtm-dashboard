/**
 * v94 (BP-32, DATA_MODEL §3a, D650, D656): shared workspaces on one device's database.
 *   - memberships gains the invite columns (one pending row per normalised email, DB-80), the Viewer's
 *     "Can read meeting kits" switch, the email sharing level and the first-sales-hire mark.
 *   - owner_delegations can hold only the three non-send powers; send approval is refused by the
 *     database itself (D79, D80, GC-A10).
 *   - owner_away, owner_requests (proposals to the Owner), owner_handoffs, coaching_notes.
 *   - workspaces.viewer_redaction (on by default) and workspaces.approver_choice (the answer to
 *     "Who approves sends?", a workspace fact, so it is not kept in device-only settings).
 * Sequences and meetings belong to other prompts, so their ids are plain uuids here (no foreign key).
 */
export const SHARED_V94 = `
alter table memberships
  add column invite_email text check (invite_email is null or invite_email = lower(btrim(invite_email))),
  add column invite_expires_at timestamptz,
  add column invite_sent_count integer not null default 0 check (invite_sent_count >= 0),
  add column invite_last_sent_at timestamptz,
  add column can_read_kits boolean not null default false,
  add column last_used_at timestamptz,
  add column display_name text,
  add column device_id text,
  add column first_sales_hire boolean not null default false,
  add column sharing_level text not null default 'private' check (sharing_level in ('private','subject_only','shared'));
create unique index memberships_one_invite
  on memberships (workspace_id, invite_email) where invite_email is not null and status <> 'removed';

alter table workspaces
  add column viewer_redaction boolean not null default true,
  add column approver_choice text check (approver_choice is null or approver_choice in ('me','someone_else'));

create table owner_delegations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  grantee uuid not null references memberships(id) on delete cascade,
  action text not null check (action in ('keep_undo','proposals','unverified_ack')),
  created_at timestamptz not null default now(),
  unique (workspace_id, grantee, action)
);

create table owner_away (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table owner_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  sequence_id uuid not null,
  prepared_by uuid not null,
  status text not null default 'waiting' check (status in ('waiting','returned','approved','withdrawn')),
  before_text text not null default '',
  after_text text not null default '',
  owner_note text,
  created_at timestamptz not null default now(),
  last_nudged_at timestamptz,
  returned_at timestamptz
);
create unique index owner_requests_one_open on owner_requests (sequence_id) where status = 'waiting';

create table owner_handoffs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  to_membership uuid not null references memberships(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','lapsed','cancelled')),
  offered_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at > offered_at)
);
create unique index owner_handoffs_one_pending on owner_handoffs (workspace_id) where status = 'pending';

create table coaching_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete restrict,
  meeting_id uuid,
  note text not null check (length(note) between 1 and 2000),
  created_at timestamptz not null default now()
);
`;
