/** "Delete everything on this device" in the browser (D275, client-only): rights/delete-device.ts with this browser's storage. */
import type { Db } from "@/lib/db/open";
import { clearKeys, type KvBackend } from "@/lib/ai/keystore";
import { withBackupLock } from "@/lib/backup/auto";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { idbPrivateFiles, opfsPrivateFiles } from "@/lib/meetings/private-files";
import { deleteDevice, DEVICE_DELETE_FAILED } from "@/lib/rights/delete-device";
import { deleteSampleIdb } from "@/lib/sample/browser";
import { nowMs } from "@/lib/clock";
import { dropBrowserDb, withDatabaseAlone } from "./db-alone";

export async function deleteThisDevice(o: { db: Db; keep: KvBackend; e2e: boolean }): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    // Alone first: with another tab still open nothing is touched.
    return await withBackupLock(() =>
      withDatabaseAlone(
        () =>
          deleteDevice({
            db: o.db,
            keep: o.keep,
            closeOtherTabs: async () => undefined,
            clearFiles: async () => {
              for (const files of [await opfsPrivateFiles().catch(() => null), idbPrivateFiles()]) {
                for (const name of (await files?.list()) ?? []) await files?.del(name);
              }
            },
            clearKey: clearKeys,
            clearSafetyCopies: () => createSafetyCopies(idbSafetyStore(), { nowMs }).clear(),
            dropDatabase: async () => {
              await deleteSampleIdb(o.e2e);
              await o.db.close();
              await dropBrowserDb(o.e2e ? "/pglite/gtm-dashboard-e2e" : "/pglite/gtm-dashboard");
            },
          }),
        { untilReload: !o.e2e },
      ),
    );
  } catch {
    return { ok: false, message: DEVICE_DELETE_FAILED };
  }
}
