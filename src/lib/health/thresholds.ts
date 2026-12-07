/**
 * Sending-health thresholds (GC-E1, GC-E2, F-S4-11, D470, D471; EM-49, EM-50, EM-56) and the pure
 * decisions on them. Rates in percent. Spam complaints come from the app's spam-like-reply proxy
 * (no Postmaster data): with no data the rate is unknown (null), never 0%.
 */
export const HEALTH_THRESHOLDS = {
  /** GC-E1: alert at ≥1% bounces (rolling 7 days). */
  bounceAlertPct: 1,
  /** GC-E1: pause above 2% (rolling 7 days, at least 50 sends); exactly 2% only alerts. */
  bouncePausePct: 2,
  bounceWindowDays: 7,
  bounceMinSends: 50,
  /** EM-49: 3 hard bounces in 24 h pause whatever the denominator. */
  hardBounces24hPause: 3,
  /** GC-E2: spam-like ≥0.1% over 30 days pauses the mailbox (≥100 sends). */
  complaintPausePct: 0.1,
  /** GC-E2: ≥0.3% halts every mailbox on the domain. */
  complaintHaltPct: 0.3,
  complaintWindowDays: 30,
  complaintMinSends: 100,
  /** GC-E2: under 100 sends, 2 spam-like replies in 7 days pause. */
  lowVolumeSpamLike7d: 2,
  /** Opt-outs above 5% over at least 100 sends: an alert only. */
  optOutAlertPct: 5,
  optOutMinSends: 100,
} as const;

const T = HEALTH_THRESHOLDS;

export type BounceAction = "none" | "alert" | "pause";

export function bounceAction(i: { sends7d: number; bounces7d: number; hardBounces24h: number }): BounceAction {
  if (i.hardBounces24h >= T.hardBounces24hPause) return "pause";
  if (i.sends7d <= 0 || i.bounces7d <= 0) return "none";
  // Integer comparisons: bounces/sends > 2% ⇔ 100·bounces > 2·sends (no float edge at exactly 2%).
  if (i.sends7d >= T.bounceMinSends && 100 * i.bounces7d > T.bouncePausePct * i.sends7d) return "pause";
  if (100 * i.bounces7d >= T.bounceAlertPct * i.sends7d) return "alert";
  return "none";
}

export interface ComplaintDecision {
  action: "none" | "pause_mailbox" | "halt_domain";
  rate: number | null;
  source: "proxy";
}

export function complaintAction(i: { sends30d: number; spamLike30d: number; spamLike7d: number }): ComplaintDecision {
  if (i.sends30d < T.complaintMinSends) {
    return { action: i.spamLike7d >= T.lowVolumeSpamLike7d ? "pause_mailbox" : "none", rate: null, source: "proxy" };
  }
  const rate = (100 * i.spamLike30d) / i.sends30d;
  // ≥0.3% ⇔ 1000·spam ≥ 3·sends; ≥0.1% ⇔ 1000·spam ≥ sends (integers, exact at the edges).
  if (1000 * i.spamLike30d >= 10 * T.complaintHaltPct * i.sends30d) return { action: "halt_domain", rate, source: "proxy" };
  if (i.spamLike30d > 0 && 1000 * i.spamLike30d >= 10 * T.complaintPausePct * i.sends30d) return { action: "pause_mailbox", rate, source: "proxy" };
  return { action: "none", rate, source: "proxy" };
}

export function optOutAction(i: { sends: number; optOuts: number }): "none" | "alert" {
  if (i.sends < T.optOutMinSends) return "none";
  return 100 * i.optOuts > T.optOutAlertPct * i.sends ? "alert" : "none";
}
