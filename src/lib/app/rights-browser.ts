/** The browser side of the data rights actions (client-only): other tabs, private files, the database file and downloads. */
import type { Db } from "@/lib/db/open";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { nowMs } from "@/lib/clock";
import type { createRightsApi } from "./rights-view";
import { askOtherTabsToLetGo, dropBrowserDb, withDatabaseAlone } from "./db-alone";

export const clearSafetyCopies = (): Promise<void> => createSafetyCopies(idbSafetyStore(), { nowMs }).clear();

/** A download the browser saves like any other file. */
export function saveFile(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type RightsDeps = Parameters<typeof createRightsApi>[0];

export function browserRights(o: {
  db: Db;
  e2e: boolean;
  files: RightsDeps["files"];
  /** The database is gone; the other tabs are still waiting. */
  dropped: () => void;
}): Pick<RightsDeps, "closeOtherTabs" | "files" | "clearSafetyCopies" | "dropDatabase" | "save"> {
  return {
    closeOtherTabs: async () => askOtherTabsToLetGo(),
    files: o.files,
    clearSafetyCopies,
    dropDatabase: () =>
      withDatabaseAlone(
        async () => {
          await o.db.close();
          await dropBrowserDb(o.e2e ? "/pglite/gtm-dashboard-e2e" : "/pglite/gtm-dashboard");
          o.dropped();
        },
        { untilReload: false },
      ),
    save: saveFile,
  };
}
