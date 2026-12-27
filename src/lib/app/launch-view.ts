/**
 * The app's launch in the browser (BP-13b, D482), loaded with import() after the database
 * opens: runs src/lib/recovery/launch.ts (restore from Drive when this browser is empty, the
 * post-restore hold, an interrupted backup, Google pausing our client) and turns its result
 * into the words LaunchNotes shows. A restore replaces the IndexedDB database in place.
 */
import { PgliteClient } from "@/lib/db/client";
import { openDatabase, type Db } from "@/lib/db/open";
import type { DriveBackupStore } from "@/lib/backup/drive";
import { GmailAdapter, gmailFetchTransport } from "@/lib/mail/gmail";
import type { GoogleToken } from "@/lib/auth/token";
import type { E2EConfig } from "./fakes-bridge";
import type { DrillFakes } from "./drill-bridge";
import { keepThisDevice, openApp, restoreVersion, resumeRecovery, type LaunchResult, type TokenAnswer } from "@/lib/recovery/launch";
import { provider, isProvided } from "@/lib/contracts/providers";
import type { RestoreHold } from "@/lib/contracts/restore-hold";
import { restoreAndCount } from "@/lib/app/browser-db";
import { writeBrowserDb } from "@/lib/app/restore-cut";
import { markReplacing, withDatabaseAlone } from "@/lib/app/db-alone";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { hasFounderWork } from "@/lib/recovery/founder-work";
import { keepOptOuts } from "@/lib/rights/keep-store";
import { applyCarried, carriedOptOuts } from "@/lib/rights/carry-opt-outs";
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

/** What a launch needs from this page; the fakes exist only under Playwright. */
export async function browserLaunchDeps(o: {
  db: Db;
  cfg: E2EConfig | null;
  fakes: DrillFakes | null;
  store: DriveBackupStore;
  deviceId: string;
  signin: () => GoogleToken | null;
  gmail: () => GoogleToken | null;
}): Promise<Omit<BrowserLaunchDeps, "db">> {
  const transport = o.fakes
    ? o.fakes.gmail
    : o.cfg
      ? (await import("./fakes-gmail")).fakeGmailTransport({ address: o.cfg.email ?? "founder@example.com", nowMs }).transport
      : gmailFetchTransport();
  return {
    ws: (await o.db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id,
    e2e: !!o.cfg,
    store: o.store,
    gmail: new GmailAdapter({ transport, getToken: () => o.gmail() ?? (o.fakes ? o.fakes.gmailToken() : null), nowMs }),
    mailboxId: "",
    deviceId: o.deviceId,
    nowMs,
    requestToken: async () => (o.fakes?.googleDisabled() ? { ok: false, error: "invalid_client" } : { ok: true, token: o.signin() }),
  };
}

const HOLD_RETRY_MS = 5_000; // Playwright runs only; the live site retries in data-safety.ts
/** One more try at the post-restore check, later; `again` when it is still pending, `cleared` when it finished. */
export function retryHold(
  d: Omit<BrowserLaunchDeps, "db"> & { getDb: () => Db | null },
  stopped: () => boolean,
  again: () => void,
  cleared: () => void,
): ReturnType<typeof setTimeout> {
  return setTimeout(async () => {
    const db = d.getDb();
    if (stopped() || !db) return;
    const r = await resumeInBrowser({ ...d, db }, 1).catch(() => null);
    if (stopped()) return;
    if (!r || r.result.recovery === "pending") again();
    else cleared();
  }, HOLD_RETRY_MS);
}

function dbName(e2e: boolean): string {
  return e2e ? "gtm-dashboard-e2e" : "gtm-dashboard";
}

/** True once a restore on this page closed the database it had open: only a reload opens one again. */
let closed = false;
export const databaseWasClosed = (): boolean => closed;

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
 * until the new bytes have opened and every other tab has let go (D275). The mark set here stays
 * until sending is on hold in the new copy (holdThenDone): a page that dies earlier gets the old
 * work back.
 */
async function replaceBrowserDb(old: Db, bytes: Uint8Array, e2e: boolean): Promise<Db> {
  await restoreAndCount(bytes);
  const name = dbName(e2e);
  return withDatabaseAlone(
    async () => {
      // Opt-outs and erasures here may be newer than the backup, so they come along (DB-101).
      const carried = await carriedOptOuts(old);
      if (!e2e) await keepOptOuts(old, keepIdbBackend());
      const before = (await hasFounderWork(old))
        ? await createSafetyCopies(idbSafetyStore(), { nowMs })
            .save(old.raw, "restore")
            .catch((e: unknown) => {
              throw new RestoreNotFinished((e as Error)?.message); // no room for the copy: change nothing
            })
        : null;
      await old.close();
      closed = true;
      markReplacing(before ? "copy" : "none");
      try {
        const next = await openDatabase(new PgliteClient(await writeBrowserDb(name, bytes)));
        await applyCarried(next, carried).catch(async (e: unknown) => {
          await next.close(); // or the old work can't be put back over it
          throw e;
        });
        return next;
      } catch (e) {
        if (before) {
          await (await writeBrowserDb(name, before)).close(); // no room for the new one: put the work back
          markReplacing(null);
        }
        throw new RestoreNotFinished((e as Error)?.message);
      }
    },
    { untilReload: !e2e },
  );
}

/** The restore is done once sending is on hold in the new copy; until then the mark stays. */
function holdThenDone(): RestoreHold {
  const hold = provider("restore-hold");
  return {
    active: (db) => hold.active(db),
    catchUp: (db, ws, o) => hold.catchUp(db, ws, o),
    onRestored: async (db, o) => {
      await hold.onRestored(db, o);
      markReplacing(null);
    },
  };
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
    recovery: holdThenDone(),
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
  await holdThenDone().onRestored(next, { backupAtMs: Number(id.split("-").pop()) });
  return true;
}

/** Retry the post-restore catch-up; LaunchNotes drops the hold line when it finishes. */
export async function resumeInBrowser(d: BrowserLaunchDeps, attempts?: number): Promise<{ result: LaunchResult; notes: LaunchNotesView }> {
  const result = await resumeRecovery(launchDeps(d, { db: d.db }), attempts);
  return { result, notes: notesFrom(result, isProvided("restore-hold")) };
}
