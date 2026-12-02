/**
 * Storage health (ARCHITECTURE_V2_INTEGRITY §2). Asks the browser to persist storage,
 * reports whether data might be cleared (DB-104), warns near the quota, and detects a
 * private/incognito window where real work must be blocked but demo mode still works
 * (DB-106). The browser APIs are behind StorageEnv so the logic is testable with fakes.
 */
export interface StorageEnv {
  persist(): Promise<boolean>;
  persisted(): Promise<boolean>;
  estimate(): Promise<{ usage: number; quota: number }>;
}

export const PERSIST_DENIED_MESSAGE = "Your browser may clear data — keep backups on";
export const PRIVATE_WINDOW_MESSAGE = "Private window: your work won't be kept";

/** Warn when storage is this full (DB-105). */
export const STORAGE_WARN_THRESHOLD = 0.7;

/** A private window typically offers far less than this much storage. */
const EPHEMERAL_QUOTA_CEILING = 300_000_000;

/** Ask the browser to keep this origin's data (after sign-in, after install). */
export async function requestPersistence(env: StorageEnv): Promise<boolean> {
  return env.persist();
}

export interface StorageStatus {
  persisted: boolean;
  usagePct: number;
  atRisk: boolean;
  message: string | null;
}

export async function storageStatus(env: StorageEnv): Promise<StorageStatus> {
  const persisted = await env.persisted();
  const { usage, quota } = await env.estimate();
  const usagePct = quota > 0 ? usage / quota : 0;
  return {
    persisted,
    usagePct,
    atRisk: usagePct >= STORAGE_WARN_THRESHOLD,
    message: persisted ? null : PERSIST_DENIED_MESSAGE,
  };
}

export interface EphemeralResult {
  ephemeral: boolean;
  message: string | null;
  realWorkAllowed: boolean;
  demoAllowed: boolean;
}

export async function detectEphemeral(env: StorageEnv): Promise<EphemeralResult> {
  const persisted = await env.persisted();
  const granted = await env.persist();
  const { quota } = await env.estimate();
  const ephemeral = !persisted && !granted && quota > 0 && quota < EPHEMERAL_QUOTA_CEILING;
  if (ephemeral) {
    return { ephemeral: true, message: PRIVATE_WINDOW_MESSAGE, realWorkAllowed: false, demoAllowed: true };
  }
  return { ephemeral: false, message: null, realWorkAllowed: true, demoAllowed: true };
}
