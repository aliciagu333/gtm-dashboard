/**
 * "What changed" (BP-28, F-S7-07, D614): the append-only config changelog and the badge on drafts.
 * Drafts carry the config version they were generated under, so the badge is a join from that
 * version to the changelog row that applied it; drafts from an older version show none.
 */
import type { PgClient } from "@/lib/db/client";

type Reader = Pick<PgClient, "query">;

export interface ChangelogRow {
  id: string;
  version: number;
  configKey: string;
  kind: string;
  reason: string;
  at: string;
  proposalId: string | null;
  lessonId: string | null;
}

export async function listChangelog(db: Reader, ws: string, opts: { limit?: number } = {}): Promise<ChangelogRow[]> {
  const r = await db.query<{
    id: string;
    version: number;
    config_key: string;
    kind: string;
    reason: string;
    at: string;
    proposal_id: string | null;
    lesson_id: string | null;
  }>(
    `select id::text as id, version, config_key, kind, reason, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
            proposal_id::text as proposal_id, lesson_id::text as lesson_id
       from config_changelog where workspace_id = $1 order by seq desc limit $2`,
    [ws, Math.min(Math.max(opts.limit ?? 50, 1), 200)],
  );
  return r.rows.map((x) => ({
    id: x.id,
    version: Number(x.version),
    configKey: x.config_key,
    kind: x.kind,
    reason: x.reason,
    at: x.at,
    proposalId: x.proposal_id,
    lessonId: x.lesson_id,
  }));
}

export interface WhatChangedBadge {
  changelogId: string;
  proposalId: string | null;
  lessonId: string | null;
  reason: string;
  href: string;
}

export const changelogHref = (id: string) => `/accounts?tab=lessons&change=${encodeURIComponent(id)}`;

/** The badge for a draft generated under this config version, or null (older drafts show none). */
export async function whatChangedBadge(db: Reader, ws: string, input: { stage: string; configVersion: number }): Promise<WhatChangedBadge | null> {
  const r = await db.query<{ id: string; proposal_id: string | null; lesson_id: string | null; reason: string }>(
    `select id::text as id, proposal_id::text as proposal_id, lesson_id::text as lesson_id, reason
       from config_changelog
      where workspace_id = $1 and kind = 'apply' and version = $2 and (stage = $3 or stage is null)
      order by seq desc limit 1`,
    [ws, input.configVersion, input.stage],
  );
  const row = r.rows[0];
  if (!row) return null;
  return { changelogId: row.id, proposalId: row.proposal_id, lessonId: row.lesson_id, reason: row.reason, href: changelogHref(row.id) };
}
