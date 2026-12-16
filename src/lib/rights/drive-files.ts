/**
 * Small JSON files in Drive's appDataFolder, read and written by name (BP-23 keep files, BP-13's
 * add-only suppression file). Every Drive answer is checked: an `{ error }` answer or a thrown
 * transport error becomes a DriveFileError, so a caller can stop before touching anything else.
 */
import type { DriveTransport } from "../backup/drive";

export class DriveFileError extends Error {
  constructor(readonly code: number | "offline") {
    super(`Drive request failed (${code})`);
  }
}

export async function driveCall<T = Record<string, unknown>>(drive: DriveTransport, req: Record<string, unknown>): Promise<T> {
  let resp: unknown;
  try {
    resp = await drive(req);
  } catch {
    throw new DriveFileError("offline");
  }
  const err = (resp as { error?: { code?: number } } | null)?.error;
  if (err) throw new DriveFileError(err.code ?? 500);
  return (resp ?? {}) as T;
}

export interface DriveEntry {
  id: string;
  name: string;
}

export async function listDriveFiles(drive: DriveTransport): Promise<DriveEntry[]> {
  const r = await driveCall<{ files?: DriveEntry[] }>(drive, { op: "files.list", spaces: "appDataFolder" });
  return (r.files ?? []).map((f) => ({ id: String(f.id), name: String(f.name) }));
}

function toText(data: unknown): string {
  if (typeof data === "string") return data;
  if (data instanceof Uint8Array) return new TextDecoder().decode(data);
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(data));
  return JSON.stringify(data ?? null);
}

/** The parsed JSON of the named file, or null when it does not exist or is not JSON. */
export async function readDriveJson<T>(drive: DriveTransport, name: string, files?: DriveEntry[]): Promise<T | null> {
  const f = (files ?? (await listDriveFiles(drive))).find((x) => x.name === name);
  if (!f) return null;
  const r = await driveCall<{ data?: unknown }>(drive, { op: "files.get", fileId: f.id, alt: "media" });
  try {
    return JSON.parse(toText(r.data)) as T;
  } catch {
    return null;
  }
}

/** Replaces the named file's content (creating it the first time). */
export async function writeDriveJson(drive: DriveTransport, name: string, value: unknown, files?: DriveEntry[]): Promise<void> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const f = (files ?? (await listDriveFiles(drive))).find((x) => x.name === name);
  if (f) await driveCall(drive, { op: "files.update", fileId: f.id, bytes, mimeType: "application/json" });
  else await driveCall(drive, { op: "files.create", name, parents: ["appDataFolder"], bytes, mimeType: "application/json" });
}
