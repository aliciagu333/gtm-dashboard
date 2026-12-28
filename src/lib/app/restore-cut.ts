/**
 * A restore cut off half way (the tab closed or the computer slept while the new copy was being
 * written) leaves a half-written database the app can't open (D275). A mark is set just before the
 * old database goes and cleared when the new one has opened; a page that finds the mark puts the
 * work that was here back from its safety copy before it opens anything.
 */
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { nowMs } from "@/lib/clock";
import { REPLACING_KEY, dropBrowserDb } from "./db-alone";
import { forceBufferedWasm } from "./buffered-wasm";

/** Writes `bytes` as this browser's database; the caller closes it. */
export async function writeBrowserDb(name: string, bytes: Uint8Array) {
  await dropBrowserDb(`/pglite/${name}`);
  const { PGlite } = await import("@electric-sql/pglite");
  return PGlite.create(`idb://${name}`, { loadDataDir: new Blob([bytes as unknown as BlobPart]) });
}

export async function finishCutRestore(name: string): Promise<void> {
  forceBufferedWasm();
  const repair = async () => {
    const mark = localStorage.getItem(REPLACING_KEY);
    if (!mark) return; // another tab has just done it
    const copies = createSafetyCopies(idbSafetyStore(), { nowMs });
    const newest = mark === "copy" ? (await copies.list()).find((c) => c.reason === "restore") : undefined;
    const bytes = newest ? await copies.read(newest.id) : null;
    // With no copy there was nothing here to keep: an empty start brings the backup back at sign-in.
    if (bytes) await (await writeBrowserDb(name, bytes)).close();
    else await dropBrowserDb(`/pglite/${name}`);
    localStorage.removeItem(REPLACING_KEY);
  };
  await (navigator.locks ? navigator.locks.request("gtm-repair", repair) : repair());
}
