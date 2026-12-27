/**
 * Keeps the founder's work safe while the app is open (D273, client-only): asks the browser to keep
 * its storage, carries Google access from page to page, checks Drive for newer or missing work as
 * soon as Google is connected, and backs up by itself. GtmApp starts it once storage is open.
 */
import type { Db } from "@/lib/db/open";
import type { BackupManager } from "@/lib/backup/manager";
import type { LaunchNotesView } from "@/components/LaunchNotes";
import { createAutoBackup, withBackupLock, type AutoBackupOutcome } from "@/lib/backup/auto";
import { subscribeChanges } from "@/lib/db/changes";
import { launchInBrowser, resumeInBrowser, type BrowserLaunchDeps } from "./launch-view";
import { OtherTabsOpen } from "./db-alone";

const CHECK_MS = 60_000;
const HOLD_RETRY_MS = 30_000;
const RESTORED_KEY = "gtm.restored";
export const OTHER_TABS_MESSAGE = "Your backup is ready to come back, but this app is open in another tab. Close the other tabs, then reload this page.";

export interface DataSafetyDeps {
  launch: Omit<BrowserLaunchDeps, "db">;
  getDb: () => Db | null;
  manager: BackupManager;
  /** A Google token that can reach Drive, in this tab, now. */
  hasDrive: () => boolean;
  hasGmail: () => boolean;
  /** The header chip and the backup problem line. */
  refresh: (out: AutoBackupOutcome) => Promise<void>;
  notes: (n: LaunchNotesView) => void;
}

export interface DataSafety {
  /** Google was just connected: bring back missing work first, then back up. Resolves false when the page reloads. */
  googleArrived(): Promise<boolean>;
  stop(): void;
}

/** What a restore told the founder, kept over the reload that follows it. */
export function takeRestoredNote(): string | null {
  try {
    const t = sessionStorage.getItem(RESTORED_KEY);
    sessionStorage.removeItem(RESTORED_KEY);
    return t;
  } catch {
    return null;
  }
}
export function reloadAfterRestore(text: string): void {
  try {
    sessionStorage.setItem(RESTORED_KEY, text);
  } catch {
    // Storage is blocked: the restore still happened; only this line is lost.
  }
  window.location.reload();
}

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
    done: d.refresh,
  });

  // The post-restore check needs Gmail: try again while it is connected, until it clears (DB-101).
  const retryHold = () => {
    holdTimer = setTimeout(async () => {
      const db = d.getDb();
      if (stopped || !db) return;
      const r = d.hasGmail() ? await resumeInBrowser({ ...d.launch, db }, 1).catch(() => null) : null;
      if (!r || r.result.recovery === "pending") return retryHold();
      d.notes(r.notes);
    }, HOLD_RETRY_MS);
  };

  const check = async (): Promise<boolean> => {
    const db = d.getDb();
    if (!db || db.readOnly || !d.hasDrive()) return true;
    try {
      const out = await withBackupLock(() => launchInBrowser({ ...d.launch, db }));
      if (out.result.restored) {
        reloadAfterRestore(out.result.header.text);
        return false;
      }
      checked = true;
      d.notes(out.notes);
      if (out.result.recovery === "pending") retryHold();
      void auto.flush();
    } catch (e) {
      if (e instanceof OtherTabsOpen) d.notes({ restored: null, hold: null, problem: null, paused: null, comparison: null, alert: OTHER_TABS_MESSAGE });
    }
    return true;
  };

  const googleArrived = (): Promise<boolean> => (checked ? auto.flush().then(() => true) : (checking ??= check().finally(() => (checking = null))));

  // Founder actions publish a notice; what the app saves by itself (replies, jobs) is found by the minute check.
  const unsubscribe = subscribeChanges(() => auto.changed());
  const poll = setInterval(() => {
    if (!checked) return void (d.hasDrive() && googleArrived());
    void d.manager.chip().then((c) => c.needsFix && auto.changed()).catch(() => undefined);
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
