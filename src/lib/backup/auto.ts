/**
 * Automatic backups (D273, ARCHITECTURE_V2_INTEGRITY §3): 60 s after the last change, sooner than
 * five minutes even if the founder never pauses, at once when the tab is hidden, and as soon as
 * Google is connected with something unsaved. One at a time, across tabs too (the caller's lock).
 * A failure is tried again by itself, after a minute and then every five; the header chip says "Not backed up" until one verifies.
 */
export const AUTO_BACKUP_DELAY_MS = 60_000;
export const AUTO_BACKUP_MAX_WAIT_MS = 5 * 60_000;

export interface AutoBackupOutcome {
  ok: boolean;
  code?: string;
}

export interface AutoBackupDeps {
  /** Google is connected in this tab, and the launch check (restore first) has finished. */
  ready: () => boolean;
  /** There are changes the newest verified backup does not hold. */
  unsaved: () => Promise<boolean>;
  backup: () => Promise<AutoBackupOutcome>;
  /** Runs `fn` while no other tab is backing up. */
  lock: <T>(fn: () => Promise<T>) => Promise<T>;
  /** After each attempt, also one that found everything backed up: refresh the header chip and the problem line. */
  done: (out: AutoBackupOutcome) => void | Promise<void>;
}

export interface AutoBackup {
  /** Something was saved. */
  changed(): void;
  /** Back up now if anything is unsaved (tab hidden, Google just connected). */
  flush(): Promise<void>;
  stop(): void;
}

export function createAutoBackup(deps: AutoBackupDeps): AutoBackup {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waitedMs = 0;
  let failures = 0;
  let running = false;
  let again = false;
  let stopped = false;

  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clear();
    timer = setTimeout(() => {
      timer = null;
      waitedMs = 0;
      void flush();
    }, ms);
  };

  async function flush(): Promise<void> {
    if (stopped || !deps.ready()) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    clear();
    waitedMs = 0;
    let failed = false;
    try {
      const out = await deps.lock(async () => ((await deps.unsaved()) ? deps.backup() : null));
      failed = !!out && !out.ok;
      // Nothing left to do is news too: the page opening or another tab may have made the backup.
      await deps.done(out ?? { ok: true });
    } catch {
      failed = true; // storage closed or full: the chip already says it is not backed up
    } finally {
      running = false;
    }
    if (stopped) return;
    failures = failed ? failures + 1 : 0;
    if (failures > 1) schedule(AUTO_BACKUP_MAX_WAIT_MS);
    else if (failed || again) schedule(AUTO_BACKUP_DELAY_MS);
    again = false;
  }

  let lastChange = 0;
  return {
    changed() {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      // Each change restarts the 60 s, but never past the longest wait since the first one.
      const at = performance.now();
      if (timer) waitedMs += at - lastChange;
      lastChange = at;
      schedule(Math.min(AUTO_BACKUP_DELAY_MS, Math.max(0, AUTO_BACKUP_MAX_WAIT_MS - waitedMs)));
    },
    flush,
    stop() {
      stopped = true;
      clear();
    },
  };
}

/** One backup at a time across this browser's tabs (Web Locks; alone in this tab where missing). */
export function withBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  return locks ? (locks.request("gtm-backup", fn) as Promise<T>) : fn();
}
