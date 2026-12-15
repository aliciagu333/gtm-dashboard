/**
 * The app's launch in the browser (BP-13b, D482), loaded with import() after the database
 * opens: runs src/lib/recovery/launch.ts (restore from Drive when this browser is empty, the
 * post-restore hold, an interrupted backup, Google pausing our client) and turns its result
 * into the words LaunchNotes shows. A restore replaces the IndexedDB database in place.
 */
import { PgliteClient } from "@/lib/db/client";
import { openDatabase, type Db } from "@/lib/db/open";
import type { DriveBackupStore } from "@/lib/backup/drive";
import type { GmailAdapter } from "@/lib/mail/gmail";
import { openApp, resumeRecovery, type LaunchResult, type TokenAnswer } from "@/lib/recovery/launch";
import { provider, isProvided } from "@/lib/contracts/providers";
import { restoreAndCount } from "@/lib/app/browser-db";
import type { LaunchNotesView } from "@/components/LaunchNotes";
import { HOLD_TEXT } from "@/components/LaunchNotes";

export interface BrowserLaunchDeps {
  db: Db;
  ws: string;
  e2e: boolean;
  store: DriveBackupStore;
  gmail: GmailAdapter;
  mailboxId: string;
  deviceId: string;
  nowMs: () => number;
  requestToken: () => Promise<TokenAnswer>;
}

function dbName(e2e: boolean): string {
  return e2e ? "gtm-dashboard-e2e" : "gtm-dashboard";
}

/** Replace this browser's database with a verified backup (the bytes were checksum-matched). */
async function replaceBrowserDb(old: Db, bytes: Uint8Array, e2e: boolean): Promise<Db> {
  // Prove the bytes open as a database before the old one is touched.
  await restoreAndCount(bytes);
  await old.close();
  const name = dbName(e2e);
  const { PGlite } = await import("@electric-sql/pglite");
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase(`/pglite/${name}`);
    req.onsuccess = req.onerror = req.onblocked = () => res();
  });
  const pg = await PGlite.create(`idb://${name}`, { loadDataDir: new Blob([bytes as unknown as BlobPart]) });
  return openDatabase(new PgliteClient(pg));
}

export function notesFrom(r: LaunchResult, holdKnown: boolean): LaunchNotesView {
  return {
    restored: r.restored ? r.header.text : null,
    hold: holdKnown && r.recovery === "pending" ? HOLD_TEXT : null,
    problem: r.paused.message ? null : r.header.problem,
    paused: r.paused.message,
    comparison: r.comparison
      ? { localChanges: r.comparison.local.changeCounter, backupChanges: r.comparison.backup.changeCounter, backupDevice: r.comparison.backup.deviceId }
      : null,
    alert: null,
  };
}

function launchDeps(d: BrowserLaunchDeps, current: { db: Db }) {
  return {
    db: current.db,
    ws: d.ws,
    deviceId: d.deviceId,
    store: d.store,
    gmail: d.gmail,
    mailboxId: d.mailboxId,
    nowMs: d.nowMs,
    requestToken: d.requestToken,
    restoreAndCount,
    recovery: provider("restore-hold"),
    replaceDb: async (bytes: Uint8Array) => {
      current.db = await replaceBrowserDb(current.db, bytes, d.e2e);
      return current.db;
    },
  };
}

export async function launchInBrowser(d: BrowserLaunchDeps): Promise<{ db: Db; result: LaunchResult; notes: LaunchNotesView }> {
  const current = { db: d.db };
  const result = await openApp(launchDeps(d, current));
  return { db: result.db, result, notes: notesFrom(result, isProvided("restore-hold")) };
}

/** Retry the post-restore catch-up; LaunchNotes drops the hold line when it finishes. */
export async function resumeInBrowser(d: BrowserLaunchDeps, attempts?: number): Promise<{ result: LaunchResult; notes: LaunchNotesView }> {
  const result = await resumeRecovery(launchDeps(d, { db: d.db }), attempts);
  return { result, notes: notesFrom(result, isProvided("restore-hold")) };
}
