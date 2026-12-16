/**
 * Review history readers (BP-24): the Rejected view (F-S3-12) and the review-health panel
 * (F-S3-13b), over BP-08's review_actions. Rejected = a skip with a reason; nothing here deletes
 * (only BP-23's erasure removes a rejected draft). Before BP-08's table exists both read empty.
 */
import type { Db } from "../db/open";
import type { Role } from "../ui/permissions";

export const REJECT_REASONS = ["wrong_fit", "bad_timing", "already_talking", "other"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const REASON_LABELS: Record<RejectReason, string> = {
  wrong_fit: "Wrong fit",
  bad_timing: "Bad timing",
  already_talking: "Already talking",
  other: "Other",
};

async function hasReviews(db: Db): Promise<boolean> {
  const r = await db.query<{ t: string | null }>("select to_regclass('public.review_actions')::text as t");
  return r.rows[0].t !== null;
}

export interface RejectedItem {
  subjectId: string;
  reason: RejectReason;
  atMs: number;
}

export async function listRejected(db: Db, ws: string, opts: { reason?: RejectReason }): Promise<RejectedItem[]> {
  if (!(await hasReviews(db))) return [];
  const r = await db.query<{ subject_id: string; reason_code: RejectReason; at: number }>(
    `select subject_id::text, reason_code, (extract(epoch from created_at) * 1000)::float8 as at
       from review_actions
      where workspace_id = $1 and verdict in ('skip','reject') and reason_code is not null and ($2::text is null or reason_code = $2)
      order by created_at desc`,
    [ws, opts.reason ?? null],
  );
  return r.rows.map((x) => ({ subjectId: x.subject_id, reason: x.reason_code, atMs: Number(x.at) }));
}

export interface ReviewHealth {
  acceptPct: number;
  editPct: number;
  rejectPct: number;
  secondsPerReview: number;
  /** Age of the oldest review in the window; null with no reviews. */
  oldestItemAgeMs: number | null;
  reviews: number;
  whoCanSee: string;
}

export const HEALTH_AUDIENCE = "Only you and the Owner see this.";

/**
 * The founder's own review habits over the last 30 days. Visible to the person reviewed and to
 * the Owner, and it says so on screen; anyone else gets null (D118: v1 has one founder, the Owner).
 */
export async function reviewHealth(
  db: Db,
  ws: string,
  opts: { viewerRole: Role; viewerIsSubject: boolean; nowMs: number },
): Promise<ReviewHealth | null> {
  if (opts.viewerRole !== "owner" && !opts.viewerIsSubject) return null;
  if (!(await hasReviews(db))) return null;
  const r = await db.query<{ verdict: string; n: number; secs: number | null; oldest: number | null }>(
    `select verdict, count(*)::int as n, sum(coalesce(seconds, 0))::float8 as secs,
            min(extract(epoch from created_at) * 1000)::float8 as oldest
       from review_actions
      where workspace_id = $1 and created_at > to_timestamp($2 / 1000.0) - interval '30 days' and verdict <> 'later'
      group by verdict`,
    [ws, opts.nowMs],
  );
  const total = r.rows.reduce((a, x) => a + Number(x.n), 0);
  if (total === 0) return null;
  const nOf = (vs: string[]) => r.rows.filter((x) => vs.includes(x.verdict)).reduce((a, x) => a + Number(x.n), 0);
  const pct = (k: number) => Math.round((k / total) * 100);
  const oldest = Math.min(...r.rows.map((x) => Number(x.oldest)));
  return {
    acceptPct: pct(nOf(["approve"])),
    editPct: pct(nOf(["edit"])),
    rejectPct: pct(nOf(["skip", "reject"])),
    secondsPerReview: r.rows.reduce((a, x) => a + Number(x.secs ?? 0), 0) / total,
    oldestItemAgeMs: Number.isFinite(oldest) ? opts.nowMs - oldest : null,
    reviews: total,
    whoCanSee: HEALTH_AUDIENCE,
  };
}
