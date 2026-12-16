/**
 * Google Drive appDataFolder store (ARCHITECTURE_V2_INTEGRITY §3, §5). Wraps a transport
 * (the real Drive API fetch, or the fake in tests) and turns Drive responses into typed
 * results — never a throw, never a silent failure. The Google token is checked before every
 * call (expired → token_expired, so a backup WAITS for "Keep connected" instead of a 401 —
 * UI-97); a 403 storageQuotaExceeded becomes quota_full (DB-113). The token stays in memory.
 */
import type { GoogleToken } from "../auth/token";
import { isExpiredToken } from "../auth/token";

export type DriveCode = "quota_full" | "token_expired" | "offline" | "not_found" | "drive_error";
export type DriveResult<T> = { ok: true; value: T } | { ok: false; code: DriveCode; message: string };
export type DriveTransport = (request: Record<string, unknown>) => unknown | Promise<unknown>;

export interface DriveStoreDeps {
  transport: DriveTransport;
  getToken: () => GoogleToken | null;
  nowMs: () => number;
}

const MESSAGES: Record<DriveCode, string> = {
  quota_full: "Your Google Drive is full. Free up space in Drive, then back up again.",
  token_expired: "Your Google sign-in expired. Click Keep connected to continue.",
  offline: "Couldn't reach Google Drive. Check your connection and try again.",
  not_found: "That backup wasn't found in your Drive.",
  drive_error: "Google Drive returned an error. Please try again.",
};

function fail(code: DriveCode): DriveResult<never> {
  return { ok: false, code, message: MESSAGES[code] };
}

function errorOf(resp: unknown): DriveResult<never> | null {
  const err = (resp as { error?: { code?: number; errors?: Array<{ reason?: string }> } })?.error;
  if (!err) return null;
  const reason = err.errors?.[0]?.reason;
  if (err.code === 403 && reason === "storageQuotaExceeded") return fail("quota_full");
  if (err.code === 401) return fail("token_expired");
  if (err.code === 404) return fail("not_found");
  return fail("drive_error");
}

export interface DriveFileInfo {
  id: string;
  name: string;
  appProperties?: Record<string, string>;
}

export class DriveBackupStore {
  constructor(private readonly deps: DriveStoreDeps) {}

  private tokenGuard(): DriveResult<never> | null {
    const t = this.deps.getToken();
    if (!t || isExpiredToken(t, this.deps.nowMs())) return fail("token_expired");
    return null;
  }

  private async send(req: Record<string, unknown>): Promise<{ resp: unknown } | DriveResult<never>> {
    try {
      return { resp: await this.deps.transport(req) };
    } catch {
      return fail("offline");
    }
  }

  /** `appProperties` (string values) travel with the file, so a wiped browser can still tell
   * which backup is newest and what its checksum must be (BP-13b, DB-103, DB-111). */
  async upload(name: string, bytes: Uint8Array, appProperties?: Record<string, string>): Promise<DriveResult<{ fileId: string }>> {
    const g = this.tokenGuard();
    if (g) return g;
    const sent = await this.send({ op: "files.create", name, bytes, parents: ["appDataFolder"], ...(appProperties ? { appProperties } : {}) });
    if ("ok" in sent) return sent;
    const e = errorOf(sent.resp);
    if (e) return e;
    return { ok: true, value: { fileId: (sent.resp as { id: string }).id } };
  }

  async download(fileId: string): Promise<DriveResult<{ bytes: Uint8Array }>> {
    const g = this.tokenGuard();
    if (g) return g;
    const sent = await this.send({ op: "files.get", fileId });
    if ("ok" in sent) return sent;
    const e = errorOf(sent.resp);
    if (e) return e;
    const data = (sent.resp as { data?: Uint8Array; bytes?: Uint8Array }).data ?? (sent.resp as { bytes?: Uint8Array }).bytes;
    return { ok: true, value: { bytes: data as Uint8Array } };
  }

  async list(): Promise<DriveResult<{ files: DriveFileInfo[] }>> {
    const g = this.tokenGuard();
    if (g) return g;
    const sent = await this.send({ op: "files.list" });
    if ("ok" in sent) return sent;
    const e = errorOf(sent.resp);
    if (e) return e;
    return { ok: true, value: { files: (sent.resp as { files?: DriveFileInfo[] }).files ?? [] } };
  }

  async remove(fileId: string): Promise<DriveResult<void>> {
    const g = this.tokenGuard();
    if (g) return g;
    const sent = await this.send({ op: "files.delete", fileId });
    if ("ok" in sent) return sent;
    const e = errorOf(sent.resp);
    if (e) return e;
    return { ok: true, value: undefined };
  }
}
