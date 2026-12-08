/**
 * App mode and capabilities (ARCHITECTURE_V2_INTEGRITY §5, SEC-19). "Try with sample data"
 * always works with no sign-in; real work needs a connected Google account with the
 * drive.appdata scope granted (backups keep real work safe). Nothing sends in sample mode.
 */
export type AppMode = "signed_out" | "sample" | "connected";

export interface Capabilities {
  realWork: boolean;
  canSend: boolean;
  canBackup: boolean;
  sample: boolean;
}

export function capabilitiesFor(mode: AppMode, opts: { scopesGranted: boolean }): Capabilities {
  if (mode === "sample") {
    return { realWork: false, canSend: false, canBackup: false, sample: true };
  }
  if (mode === "connected" && opts.scopesGranted) {
    return { realWork: true, canSend: true, canBackup: true, sample: false };
  }
  return { realWork: false, canSend: false, canBackup: false, sample: false };
}

// BP-24 (F-S1-03, D571): the one place the current mode lives. The action wrapper reads it to
// refuse approve and send in sample mode; the sample database is marked too (src/lib/sample/guard.ts),
// so either signal alone refuses.
let currentMode: AppMode = "signed_out";

export function getAppMode(): AppMode {
  return currentMode;
}

export function setAppMode(mode: AppMode): void {
  currentMode = mode;
}

export interface SignedInSession {
  email: string;
  signedInAtMs: number;
}

export interface ModeSwitch {
  mode(): AppMode;
  /** The signed-in session kept in memory while the sample is open (null for a visitor). */
  session(): SignedInSession | null;
  enterSample(): void;
  /** Leaves the sample: back to the real workspace when signed in, else back to sign-in. */
  backToWorkspace(): AppMode;
}

/**
 * Enter and leave the sample. A signed-in founder keeps their session in memory while the
 * sample is open and gets it back on "Back to my workspace"; a visitor goes back to sign-in.
 */
export function createModeSwitch(init: { mode: AppMode; session: SignedInSession | null }): ModeSwitch {
  const home: AppMode = init.mode === "connected" && init.session ? "connected" : "signed_out";
  const kept = init.session;
  let mode = init.mode;
  setAppMode(mode);
  return {
    mode: () => mode,
    session: () => kept,
    enterSample() {
      mode = "sample";
      setAppMode(mode);
    },
    backToWorkspace() {
      mode = home;
      setAppMode(mode);
      return mode;
    },
  };
}
