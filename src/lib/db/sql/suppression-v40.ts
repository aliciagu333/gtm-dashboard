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
`;
