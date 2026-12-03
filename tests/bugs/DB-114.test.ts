// DB-114: two devices must never both send. One editing/sending lease lives in a Drive lock
// file with a 1-minute heartbeat; only the lease holder may send. A lease with no heartbeat
// for 5 minutes can be taken; taking the lease always pulls the newest backup first.
import { describe, it, expect } from "vitest";
import { canSendFrom, canTakeLease, HEARTBEAT_STALE_MS, type Lease } from "../../src/lib/backup/lease";
import { moveLeaseHere } from "../../src/lib/backup/devices";

const NOW = 1_700_000_000_000;
const lease = (deviceId: string, heartbeatAtMs: number): Lease => ({ deviceId, deviceName: deviceId, heartbeatAtMs });

describe("DB-114 one sending lease across devices", () => {
  it("only the lease holder may send", () => {
    const held = lease("B", NOW - 10_000);
    expect(canSendFrom(held, "A", NOW)).toBe(false);
    expect(canSendFrom(held, "B", NOW)).toBe(true);
    expect(canSendFrom(null, "A", NOW)).toBe(false);
  });

  it("a fresh foreign lease is held; a 5-minute-stale one can be taken", () => {
    expect(canTakeLease(lease("B", NOW - 10_000), NOW)).toEqual({ canTake: false, reason: "held" });
    expect(canTakeLease(lease("B", NOW - HEARTBEAT_STALE_MS), NOW)).toEqual({ canTake: true, reason: "stale" });
    expect(canTakeLease(null, NOW)).toEqual({ canTake: true, reason: "no_lease" });
  });

  it("taking the lease pulls the newest backup BEFORE writing the new lease", async () => {
    const order: string[] = [];
    const result = await moveLeaseHere({
      me: "A",
      nowMs: () => NOW,
      pullNewestBackup: async () => {
        order.push("pull");
      },
      writeLease: async () => {
        order.push("lease");
      },
      currentLease: lease("B", NOW - HEARTBEAT_STALE_MS),
    });
    expect(result.ok).toBe(true);
    expect(order).toEqual(["pull", "lease"]);
  });

  it("refuses to move the lease when the other device is active within the last minute", async () => {
    const result = await moveLeaseHere({
      me: "A",
      nowMs: () => NOW,
      pullNewestBackup: async () => {},
      writeLease: async () => {},
      currentLease: lease("B", NOW - 10_000),
    });
    expect(result.ok).toBe(false);
  });
});
