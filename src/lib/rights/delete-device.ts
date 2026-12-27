/**
 * "Delete everything on this device" (D275): this browser's database, private files, Claude key and
 * safety copies go; the founder's Drive backups stay, so signing in again brings the work back. The
 * do-not-email list and the erasure log go into the keep store first (hashes only), so nobody who
 * opted out after the last backup is ever contacted again. It reports success only once the
 * database is really gone.
 */
import type { KvBackend } from "../ai/keystore";
import type { Db } from "../db/open";
import { erasuresOf, openKeepStore, readPepper, suppressionRows } from "./keep-store";

export interface DeleteDeviceDeps {
  db: Db;
  keep: KvBackend;
  closeOtherTabs(): Promise<void>;
  clearFiles(): Promise<void>;
  clearKey(): Promise<void>;
  clearSafetyCopies(): Promise<void>;
  /** Removes the database; throws if it is still there. */
  dropDatabase(): Promise<void>;
}

export const DEVICE_DELETE_FAILED = "It couldn't be deleted. Close this app's other tabs, then try again.";
export const DEVICE_KEEP_FAILED = "Nothing was deleted: this device couldn't save your do-not-email list first. Try again.";

export async function deleteDevice(d: DeleteDeviceDeps): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const keep = openKeepStore(d.keep);
    await keep.addSuppression(await suppressionRows(d.db));
    await keep.addErasures(await erasuresOf(d.db));
    const pepper = await readPepper(d.db);
    if (pepper) await keep.setPepper(pepper);
  } catch {
    return { ok: false, message: DEVICE_KEEP_FAILED };
  }
  try {
    await d.closeOtherTabs();
    await d.clearFiles();
    await d.clearKey();
    await d.clearSafetyCopies();
    await d.dropDatabase();
  } catch {
    return { ok: false, message: DEVICE_DELETE_FAILED };
  }
  return { ok: true };
}
