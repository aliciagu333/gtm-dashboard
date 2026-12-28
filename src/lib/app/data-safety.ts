/**
 * Keeps the founder's work safe while the app is open (D273, client-only): asks the browser to keep
 * its storage, carries Google access from page to page, checks Drive for newer or missing work as
 * soon as Google is connected, and backs up by itself. GtmApp starts it once storage is open.
 */
import type { Db } from "@/lib/db/open";
import type { BackupManager } from "@/lib/backup/manager";
import type { LaunchNotesView } from "@/components/LaunchNotes";
import { createAutoBackup, withBackupLock } from "@/lib/backup/auto";
import { subscribeChanges } from "@/lib/db/changes";
import { headerStatus } from "@/lib/recovery/launch";
import { nowMs } from "@/lib/clock";
import { databaseWasClosed, launchInBrowser, resumeInBrowser, type BrowserLaunchDeps } from "./launch-view";
import { openKeepStore, applyKeepOnOpen } from "@/lib/rights/keep-store";
import { restoreWasCut } from "./db-alone";
import type { KvBackend } from "@/lib/ai/keystore";
import type { DriveTransport } from "@/lib/backup/drive";

const CHECK_MS = 60_000;
const HOLD_RETRY_MS = 30_000;
const NOTE_KEY = "gtm.note";
const GIVE_UP_KEY = "gtm.restoreFailed";
export const OTHER_TABS_MESSAGE = "Your backup is ready to come back, but this app is open in another tab. Close the other tabs, then reload this page.";
export const RESTORE_NOT_FINISHED = "That version couldn't be opened in this browser, so what you had is still here. Free up some space on this device, then try again.";
export const UPDATE_NOT_FINISHED = "The app updated, but your saved data couldn't be brought up to date yet. Nothing was lost. Reload the page to try again.";
export const DELETION_FINISHED = "Your workspace is deleted. Only the do-not-email list was kept, so nobody who opted out is ever contacted again.";

export interface DataSafetyDeps {
  launch: Omit<BrowserLaunchDeps, "db">;
  getDb: () => Db | null;
  manager: BackupManager;
  /** A Google token that can reach Drive, in this tab, now. */
  hasDrive: () => boolean;
  hasGmail: () => boolean;
  refreshChip: () => Promise<void>;
  notes: (set: (prev: LaunchNotesView | null) => LaunchNotesView | null) => void;
  /** Opt-outs and erasures kept on this device and in Drive; also remembers a deletion that was cut off. */
  keep: KvBackend;
  drive: DriveTransport;
  finishDeletion: () => Promise<boolean>;
}

export interface DataSafety {
  /** Google was just connected: bring back missing work first, then back up. Resolves false when the page reloads. */
  googleArrived(): Promise<boolean>;
  stop(): void;
}

/** One line for the founder that outlives the reload it explains. */
export function takeNote(): string | null {
  try {
    const t = sessionStorage.getItem(NOTE_KEY);
    sessionStorage.removeItem(NOTE_KEY);
    return t;
  } catch {
    return null;
  }
}
/** What a page says as it opens: the line a reload left for it, and an update that didn't finish. */
export function openingNotes(db: Db): { line: string | null; notes: LaunchNotesView | null } {
  return { line: takeNote(), notes: db.migrateResult.failed ? { ...NO_NOTES, alert: UPDATE_NOT_FINISHED } : null };
}
export function reloadWithNote(text: string): void {
  try {
    sessionStorage.setItem(NOTE_KEY, text);
  } catch {
    // Storage is blocked: only this line is lost.
  }
  delete document.body.dataset.storage;
  // Setup has no place for the line, and its answers are back: Today says it and what is left to do.
  if (window.location.pathname.startsWith("/setup")) window.location.assign("/");
  else window.location.reload();
}

const NO_NOTES: LaunchNotesView = { restored: null, hold: null, problem: null, paused: null, comparison: null, alert: null };
/** A restore this browser can't finish is not tried again on every page of the same tab. */
const gaveUp = (set?: true): boolean => {
  try {
    if (set) sessionStorage.setItem(GIVE_UP_KEY, "1");
    return sessionStorage.getItem(GIVE_UP_KEY) !== null;
  } catch {
    return !!set;
  }
};

export function startDataSafety(d: DataSafetyDeps): DataSafety {
  let checked = false;
  let checking: Promise<boolean> | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  void navigator.storage?.persist?.().catch(() => false);

  const auto = createAutoBackup({
    ready: () => checked && d.hasDrive() && d.getDb()?.readOnly === false,
    unsaved: async () => (await d.manager.chip()).needsFix,
    backup: () => d.manager.backupNow(),
    lock: withBackupLock,
    done: async () => {
      await d.refreshChip();
      const db = d.getDb();
      if (!db) return;
      const h = await headerStatus(db, { nowMs: nowMs() });
      d.notes((prev) => (prev || h.problem ? { ...NO_NOTES, ...prev, problem: h.problem } : prev));
    },
  });

  // The post-restore check needs Gmail: try again while it is connected, until it clears (DB-101).
  const retryHold = () => {
    holdTimer = setTimeout(async () => {
      const db = d.getDb();
      if (stopped || !db) return;
      const r = d.hasGmail() ? await resumeInBrowser({ ...d.launch, db }, 1).catch(() => null) : null;
      if (!r || r.result.recovery === "pending") return retryHold();
      d.notes((prev) => (prev ? { ...prev, hold: null } : prev));
    }, HOLD_RETRY_MS);
  };

  const check = async (): Promise<boolean> => {
    const db = d.getDb();
    if (!db || db.readOnly || !d.hasDrive()) return true;
    try {
      // A workspace deletion cut off earlier finishes first: nothing may be backed up again.
      if ((await openKeepStore(d.keep).read()).deleting) {
        if (await d.finishDeletion()) {
          reloadWithNote(DELETION_FINISHED);
          return false;
        }
        return true;
      }
      if (gaveUp()) return true;
      const out = await withBackupLock(() => launchInBrowser({ ...d.launch, db }));
      if (out.result.restored) {
        reloadWithNote(`${out.result.header.text}. Your work is back on this device.`);
        return false;
      }
      d.notes(() => out.notes);
      // Drive didn't answer: ask again in a minute, and back nothing up over what may be there.
      if (out.result.driveRead === false || out.result.paused.backups) return true;
      checked = true;
      if (out.result.recovery === "pending") retryHold();
      // Opt-outs and erasures from the founder's other devices.
      await applyKeepOnOpen(db, { keep: d.keep, drive: d.drive });
      await auto.flush();
    } catch (e) {
      const name = (e as Error)?.name;
      if (name === "OtherTabsOpen") d.notes((prev) => ({ ...NO_NOTES, ...prev, alert: OTHER_TABS_MESSAGE }));
      if (name === "RestoreNotFinished" || restoreWasCut()) {
        gaveUp(true);
        reloadWithNote(RESTORE_NOT_FINISHED);
        return false;
      }
      // The backup is in place and only a later step failed: open it, and that step runs again.
      if (databaseWasClosed()) {
        reloadWithNote("Your work is back on this device.");
        return false;
      }
    }
    return true;
  };

  const googleArrived = (): Promise<boolean> => (checked ? auto.flush().then(() => true) : (checking ??= check().finally(() => (checking = null))));

  // Founder actions publish a notice; what the app saves by itself (replies, jobs) is found by the minute check.
  const unsubscribe = subscribeChanges(() => {
    auto.changed();
    void d.refreshChip().catch(() => undefined);
  });
  const poll = setInterval(() => {
    if (!checked) return void (d.hasDrive() && googleArrived());
    void d.manager.chip().then((c) => (c.needsFix ? auto.changed() : d.refreshChip())).catch(() => undefined);
  }, CHECK_MS);
  const onHide = () => {
    if (document.visibilityState === "hidden") void auto.flush();
  };
  document.addEventListener("visibilitychange", onHide);

  return {
    googleArrived,
    stop() {
      stopped = true;
      auto.stop();
      unsubscribe();
      clearInterval(poll);
      if (holdTimer) clearTimeout(holdTimer);
      document.removeEventListener("visibilitychange", onHide);
    },
  };
}
