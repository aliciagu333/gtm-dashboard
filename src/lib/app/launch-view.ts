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
import { keepThisDevice, openApp, restoreVersion, resumeRecovery, type LaunchResult, type TokenAnswer } from "@/lib/recovery/launch";
import { provider, isProvided } from "@/lib/contracts/providers";
import { restoreAndCount } from "@/lib/app/browser-db";
import { dropBrowserDb, withDatabaseAlone } from "@/lib/app/db-alone";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { hasFounderWork } from "@/lib/recovery/founder-work";
import { keepOptOuts } from "@/lib/rights/keep-store";
import { keepIdbBackend } from "@/lib/rights/keep-idb";
import { nowMs } from "@/lib/clock";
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

/** The new copy would not open here, so the old one was put back; the page must reload to use it. */
export class RestoreNotFinished extends Error {
  constructor(message?: string) {
    super(message ?? "the restore did not finish");
    this.name = "RestoreNotFinished";
  }
}

/**
 * Replace this browser's database with a verified backup (the bytes were checksum-matched). The
 * work that is here is copied to the device's safety store first (D274), and nothing is touched
 * until the new bytes have opened and every other tab has let go (D275).
 */
async function replaceBrowserDb(old: Db, bytes: Uint8Array, e2e: boolean): Promise<Db> {
  await restoreAndCount(bytes);
  // Opt-outs and erasures here may be newer than the backup: the keep store applies them again (DB-101).
  if (!e2e) await keepOptOuts(old, keepIdbBackend());
  const before = (await hasFounderWork(old)) ? await createSafetyCopies(idbSafetyStore(), { nowMs }).save(old.raw, "restore") : null;
  const name = dbName(e2e);
  const load = async (data: Uint8Array) => {
    await dropBrowserDb(`/pglite/${name}`);
    const { PGlite } = await import("@electric-sql/pglite");
    return PGlite.create(`idb://${name}`, { loadDataDir: new Blob([data as unknown as BlobPart]) });
  };
  return withDatabaseAlone(
    async () => {
      await old.close();
      try {
        return await openDatabase(new PgliteClient(await load(bytes)));
      } catch (e) {
        if (before) await (await load(before)).close(); // no room for the new one: put the work back
        throw new RestoreNotFinished((e as Error)?.message);
      }
    },
    { untilReload: !e2e },
  );
}

export function notesFrom(r: LaunchResult, holdKnown: boolean): LaunchNotesView {
  return {
    restored: r.restored ? r.header.text : null,
    hold: holdKnown && r.recovery === "pending" ? HOLD_TEXT : null,
    problem: r.paused.message ? null : r.header.problem,
    paused: r.paused.message,
    comparison: r.comparison
      ? { localChanges: r.comparison.local.changeCounter, backupChanges: r.comparison.backup.changeCounter, backupId: r.comparison.backup.backupId, backupDevice: r.comparison.backup.deviceId }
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

/** "Restore a version": the backup the founder picked replaces what is here (a safety copy is kept). */
export async function restoreInBrowser(d: BrowserLaunchDeps, backupId: string): Promise<LaunchResult> {
  return restoreVersion(launchDeps(d, { db: d.db }), backupId);
}

/** A safety copy from this device replaces what is here; what is here is copied first, too. */
export async function restoreSafetyCopy(db: Db, id: string, e2e: boolean): Promise<boolean> {
  const bytes = await createSafetyCopies(idbSafetyStore(), { nowMs }).read(id);
  if (!bytes) return false;
  const last = await db.query<{ id: string }>("select backup_id as id from backups where status = 'verified' order by change_counter desc, created_at desc limit 1");
  const over = { backupId: last.rows[0]?.id ?? null, changeCounter: await db.changeCounter() };
  const next = await replaceBrowserDb(db, bytes, e2e);
  await keepThisDevice(next, over, nowMs());
  // Opt-outs that arrived after the copy was made are only in Gmail and Drive until it catches up (DB-101).
  await provider("restore-hold").onRestored(next, { backupAtMs: Number(id.split("-").pop()) });
  return true;
}

/** Retry the post-restore catch-up; LaunchNotes drops the hold line when it finishes. */
export async function resumeInBrowser(d: BrowserLaunchDeps, attempts?: number): Promise<{ result: LaunchResult; notes: LaunchNotesView }> {
  const result = await resumeRecovery(launchDeps(d, { db: d.db }), attempts);
  return { result, notes: notesFrom(result, isProvided("restore-hold")) };
}
