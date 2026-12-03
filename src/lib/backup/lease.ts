/**
 * The one editing/sending lease (DB-114, ARCHITECTURE_V2_INTEGRITY §4). A lease lives in a
 * Drive lock file with a 1-minute heartbeat; only its holder may send. A user "move it here"
 * is refused while the other device is active within the last minute; a lease with no
 * heartbeat for 5 minutes can be taken automatically (after pulling the newest backup first).
 */
export const HEARTBEAT_STALE_MS = 5 * 60 * 1000;
export const MOVE_BLOCK_MS = 60 * 1000;

export interface Lease {
  deviceId: string;
  deviceName: string;
  heartbeatAtMs: number;
}

/** Only the lease holder may start sending. */
export function canSendFrom(lease: Lease | null, me: string, _nowMs: number): boolean {
  return lease !== null && lease.deviceId === me;
}

/** Whether this device opens editable or read-only. */
export function openModeForDevice(lease: Lease | null, me: string): "editable" | "read_only" {
  return lease === null || lease.deviceId === me ? "editable" : "read_only";
}

/** Automatic takeover: allowed when there is no lease, or its heartbeat is 5+ min stale. */
export function canTakeLease(
  lease: Lease | null,
  nowMs: number,
): { canTake: boolean; reason: "no_lease" | "stale" | "held" } {
  if (lease === null) return { canTake: true, reason: "no_lease" };
  if (nowMs - lease.heartbeatAtMs >= HEARTBEAT_STALE_MS) return { canTake: true, reason: "stale" };
  return { canTake: false, reason: "held" };
}

/** A user "move it here" is refused while the other device was active in the last minute. */
export function moveBlockedByActivity(lease: Lease | null, nowMs: number): boolean {
  return lease !== null && nowMs - lease.heartbeatAtMs < MOVE_BLOCK_MS;
}
