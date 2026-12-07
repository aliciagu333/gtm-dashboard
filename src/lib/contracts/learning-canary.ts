// Contract CT-W/learning-canary (D203; was CT-3): canary and rollback hooks BP-19 builds
// (src/lib/learning/canary.ts) for LG-4 and LG-5. Read by BP-20 (regression suite gates a
// change) and BP-28 (improvement proposals). A change only ever reaches at most 20% of sends.

export const CANARY_MAX_SHARE = 0.2;

export interface CanaryChange {
  changeId: string;
  bucket: string;
  /** Owner who approved it (LG-4: the proposer is not the applier). */
  approvedBy: string;
}

export interface CanaryHealth {
  sends: number;
  bounceRate: number | null;
  complaintRate: number | null;
  ownerRejectRateDelta: number | null;
  probWorse: number | null;
}

export interface LearningCanary {
  /** Starts the canary; refused (throws) without an approver or with one already running in the bucket. */
  start(ws: string, change: CanaryChange, share: number): Promise<void>;
  /** The share of sends the running change in the bucket gets: 0 when none, never above CANARY_MAX_SHARE. */
  share(ws: string, bucket: string): Promise<number>;
  /** LG-5: bounces >1%, complaints ≥0.1%, Owner reject +15 points, or P(worse) ≥0.9. */
  shouldRollback(h: CanaryHealth): boolean;
  rollback(ws: string, changeId: string, reason: string): Promise<void>;
}
