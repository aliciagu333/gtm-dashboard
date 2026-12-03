/**
 * Devices and the move-sending flow (DB-114, ARCHITECTURE_V2_INTEGRITY §4). Moving the lease
 * to this device pulls the newest backup BEFORE taking the lease, so the device that starts
 * sending always has the latest data. The local `devices` table tracks the registry; the
 * lease itself lives in a Drive lock file (written by `writeLease`).
 */
import type { Db } from "../db/open";
import { moveBlockedByActivity, type Lease } from "./lease";

export interface MoveLeaseDeps {
  me: string;
  nowMs: () => number;
  currentLease: Lease | null;
  /** Pull the newest verified backup into this device (must run first). */
  pullNewestBackup: () => Promise<void>;
  /** Write the lease file naming this device as the holder. */
  writeLease: () => Promise<void>;
}

export async function moveLeaseHere(deps: MoveLeaseDeps): Promise<{ ok: boolean; reason?: string }> {
  const now = deps.nowMs();
  if (moveBlockedByActivity(deps.currentLease, now)) {
    return { ok: false, reason: "other_device_active" };
  }
  await deps.pullNewestBackup();
  await deps.writeLease();
  return { ok: true };
}

/** Register / heartbeat this device in the local registry (through the action wrapper). */
export async function upsertDevice(
  db: Db,
  params: { deviceId: string; name: string; holdsSendLock?: boolean; nowMsIso: string },
): Promise<void> {
  await db.writeInfra(`device:${params.deviceId}:${params.nowMsIso}`, async (tx) => {
    await tx.query(
      `insert into devices (device_id, name, last_seen, holds_send_lock)
       values ($1, $2, now(), $3)
       on conflict (device_id) do update set name = excluded.name, last_seen = now(), holds_send_lock = excluded.holds_send_lock`,
      [params.deviceId, params.name, params.holdsSendLock ?? false],
    );
  });
}
