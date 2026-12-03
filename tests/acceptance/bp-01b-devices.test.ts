import { describe, it, expect } from "vitest";
import { canSendFrom, openModeForDevice, type Lease } from "../../src/lib/backup/lease";
import { moveLeaseHere } from "../../src/lib/backup/devices";

const NOW = 1_700_000_000_000;
const lease = (deviceId: string, heartbeatAtMs: number): Lease => ({ deviceId, deviceName: deviceId, heartbeatAtMs });

describe("BP-01b devices, editing lease and sending lock", () => {
  it("only the lock holder can start sending; moving the lock pulls the newest backup first", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "moving the lock pulls the newest backup first"
    const held = lease("B", NOW - 90_000); // stale enough to move (>1 min)
    expect(canSendFrom(held, "A", NOW)).toBe(false);

    const order: string[] = [];
    const moved = await moveLeaseHere({
      me: "A",
      nowMs: () => NOW,
      currentLease: held,
      pullNewestBackup: async () => void order.push("pull"),
      writeLease: async () => void order.push("lease"),
    });
    expect(moved.ok).toBe(true);
    expect(order).toEqual(["pull", "lease"]);
  });

  it("A is read-only until it pulls B's newest backup and takes the lease", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "A is read-only until it pulls B's newest backup and takes the lease"
    const bHolds = lease("B", NOW - 120_000);
    expect(openModeForDevice(bHolds, "A")).toBe("read_only");
    let pulled = false;
    const moved = await moveLeaseHere({
      me: "A",
      nowMs: () => NOW,
      currentLease: bHolds,
      pullNewestBackup: async () => {
        pulled = true;
      },
      writeLease: async () => {},
    });
    expect(moved.ok).toBe(true);
    expect(pulled).toBe(true);
    expect(openModeForDevice(lease("A", NOW), "A")).toBe("editable");
  });
});
