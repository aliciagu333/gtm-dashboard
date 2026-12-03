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
