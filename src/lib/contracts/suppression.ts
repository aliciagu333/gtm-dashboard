// Contract CT-1/suppression (D172): the suppression check and write that BP-05a
// (is_suppressed(), research gate GC-D3) and BP-11 (suppress()) build, at
// src/lib/suppression/check.ts and src/lib/suppression/suppress.ts; BP-13 extends suppress()
// to cancel everywhere. Read by BP-05a, BP-07, BP-11, BP-12a, BP-13, BP-14, BP-15, BP-25 and
// BP-26. Two homes, two conformance suites: suppression-check (BP-05a) and suppression-write
// (BP-11). Callers pass raw addresses and domains: hashing (HMAC with the founder's pepper,
// table suppression_global) happens inside, never in the caller. There is no remove: an
// opt-out can never be undone (GC-D4). Suppression holds in every workspace of the founder
// (GC-D1; suppression_global has no workspace_id): `ws` is the caller's workspace, for audit.

/** DATA_MODEL §2 suppression_reason. */
export type SuppressionReason =
  | "unsubscribe_link"
  | "reply_opt_out"
  | "not_interested"
  | "wrong_person"
  | "hard_bounce"
  | "complaint"
  | "dnc_manual"
  | "import";

/** At least one of email or domain (a target with neither is refused). Compared trimmed and
 * lower-case. An email is also checked against its own domain; suppressing one email never
 * suppresses its domain or another address. */
export interface SuppressionTarget {
  email?: string;
  domain?: string;
}

export interface SuppressionChecker {
  isSuppressed(ws: string, target: SuppressionTarget): Promise<boolean>;
}

export interface Suppressor {
  /** Idempotent; adds, never removes. */
  suppress(ws: string, target: SuppressionTarget, reason: SuppressionReason): Promise<void>;
}
