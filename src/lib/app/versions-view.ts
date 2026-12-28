/**
 * "Restore a version" (D273, D274, client-only): every backup in the founder's Drive, plus the copies
 * this browser made before an update or an earlier restore. Picking one keeps a copy of what is
 * here, then the page starts again on the picked version.
 */
import type { BackupManager } from "@/lib/backup/manager";
import { withBackupLock } from "@/lib/backup/auto";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { listVersions } from "@/lib/recovery/launch";
import { nowMs } from "@/lib/clock";
import { databaseWasClosed, restoreInBrowser, restoreSafetyCopy, type BrowserLaunchDeps } from "./launch-view";
import { restoreWasCut } from "./db-alone";
import { OTHER_TABS_MESSAGE, RESTORE_NOT_FINISHED, reloadWithNote } from "./data-safety";

export interface BackupVersion {
  id: string;
  createdAtMs: number;
  where: "drive" | "device";
}

export async function versionList(deps: BrowserLaunchDeps | null, manager: BackupManager): Promise<{ versions: BackupVersion[]; message: string | null }> {
  const drive = deps ? await listVersions(deps.store) : (await manager.listVerified()).map((b) => ({ backupId: b.backupId, createdAtMs: b.createdAtMs }));
  const device = await createSafetyCopies(idbSafetyStore(), { nowMs }).list().catch(() => []);
  const versions = [
    ...(drive ?? []).map((v): BackupVersion => ({ id: v.backupId, createdAtMs: v.createdAtMs, where: "drive" })),
    ...device.map((v): BackupVersion => ({ id: v.id, createdAtMs: v.createdAtMs, where: "device" })),
  ].sort((a, b) => b.createdAtMs - a.createdAtMs);
  return { versions, message: drive ? null : "We couldn't reach Google Drive, so only copies on this device are listed. Try again in a moment." };
}

export function versionDate(atMs: number): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(atMs);
}

/** Restores the picked version and reloads; otherwise returns why nothing changed. */
export async function restorePicked(deps: BrowserLaunchDeps, v: BackupVersion): Promise<string | null> {
  const done = `Your version from ${versionDate(v.createdAtMs)} is back. What was here before is kept under Restore a version.`;
  try {
    const failed = await withBackupLock(async () => {
      if (v.where === "device") return (await restoreSafetyCopy(deps.db, v.id, deps.e2e)) ? null : "That copy is no longer on this device. Pick another version.";
      const r = await restoreInBrowser(deps, v.id);
      return r.restored ? null : r.header.problem;
    });
    if (failed) return failed;
    reloadWithNote(done);
    return null;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === "OtherTabsOpen") return OTHER_TABS_MESSAGE;
    if (!databaseWasClosed()) return RESTORE_NOT_FINISHED; // it stopped before anything was touched
    // With the mark still set, the reload puts the old work back;
    // without it, the picked version is in place and only its reply check is left to do.
    reloadWithNote(name === "RestoreNotFinished" || restoreWasCut() ? RESTORE_NOT_FINISHED : done);
    return null;
  }
}
