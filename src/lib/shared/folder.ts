/**
 * The shared workspace folder in Google Drive (BP-32 step 1, D651, D652, D656). The app creates the
 * folder with the non-sensitive `drive.file` scope; Google Drive's own sharing is the boundary:
 *   - Admins and Members are writers on the folder; Viewers are readers on the redacted view file only.
 *   - writersCanShare is off, so no member can re-share the folder (step 1 (i)).
 *   - Removing someone deletes their Drive permissions at once: their next pull gets nothing and their
 *     writes fail at Drive (DB-83, SEC-42).
 * A Drive writer can still overwrite or delete any file in the folder (D651). Every device therefore
 * keeps its own copy of each log and key file; pullChanges compares Drive's lastModifyingUser with the
 * file's expected writer, restores a tampered or removed file from the local copy and reports a
 * security event (step 1 (g)). Ops inside a log are signed, so a rewritten log cannot forge anything.
 * Invites use Drive's own share notification (permissions.create sendNotificationEmail), never Gmail
 * send (D116).
 */
import type { DeviceKey, SignedOp } from "./merge";

/** The Drive calls this module needs; the real client and tests/support/shared-drive.ts both fit it. */
export interface DriveFileMeta {
  id: string;
  name: string;
  parents: string[];
  lastModifyingUser: string;
  modifiedTimeMs: number;
  createdTimeMs: number;
  trashed: boolean;
}
export interface SharedDrive {
  user: string;
  createFolder(name: string, parent?: string): Promise<DriveFileMeta>;
  createFile(o: { name: string; mimeType?: string; parent?: string; content: string; appProperties?: Record<string, string> }): Promise<DriveFileMeta>;
  getFile(id: string): Promise<DriveFileMeta & { content: string }>;
  updateFile(id: string, content: string): Promise<DriveFileMeta>;
  listChildren(folderId: string): Promise<DriveFileMeta[]>;
  createPermission(id: string, p: { email: string; role: "writer" | "reader"; sendNotificationEmail?: boolean }): Promise<unknown>;
  deletePermission(id: string, email: string): Promise<void>;
  setWritersCanShare(id: string, on: boolean): Promise<void>;
  offerOwnership(id: string, email: string): Promise<void>;
  acceptOwnership(id: string): Promise<void>;
  getStartPageToken(): Promise<string>;
  listChanges(pageToken: string): Promise<{ changes: Array<{ fileId: string; removed: boolean; file: DriveFileMeta | null }>; newStartPageToken: string }>;
}

export type MemberRole = "admin" | "member" | "viewer";
export const HANDOFF_TTL_MS = 7 * 86_400_000;
export const KEY_FILE = "keys.json";
export const VIEW_FILE = "view.json";
export const logFileName = (deviceId: string) => `log-${deviceId}.json`;

export async function createWorkspaceFolder(drive: SharedDrive, o: { name: string; ownerDevice: DeviceKey }) {
  const folder = await drive.createFolder(o.name);
  await drive.setWritersCanShare(folder.id, false);
  const keyFile = await drive.createFile({
    name: KEY_FILE,
    parent: folder.id,
    content: JSON.stringify({ ownerKey: o.ownerDevice.publicKey, fingerprint: o.ownerDevice.fingerprint, certificates: [] }),
  });
  const logFile = await drive.createFile({ name: logFileName(o.ownerDevice.deviceId), parent: folder.id, content: "[]" });
  const viewFile = await drive.createFile({ name: VIEW_FILE, parent: folder.id, content: "{}" });
  await drive.setWritersCanShare(viewFile.id, false);
  return { folderId: folder.id, logFileId: logFile.id, keyFileId: keyFile.id, viewFileId: viewFile.id };
}

/** Share with a teammate through Drive's own notification. Viewers get the view file only. */
export async function shareWithMember(drive: SharedDrive, o: { folderId: string; viewFileId: string; email: string; role: MemberRole }) {
  const email = o.email.trim().toLowerCase();
  if (o.role === "viewer") await drive.createPermission(o.viewFileId, { email, role: "reader", sendNotificationEmail: true });
  else await drive.createPermission(o.folderId, { email, role: "writer", sendNotificationEmail: true });
}

export async function removeMember(drive: SharedDrive, o: { folderId: string; viewFileId: string; email: string }) {
  const email = o.email.trim().toLowerCase();
  await drive.deletePermission(o.folderId, email);
  await drive.deletePermission(o.viewFileId, email);
}

/** A role change is a Drive access change at once: writer on the folder, or reader on the view file. */
export async function changeMemberRole(drive: SharedDrive, o: { folderId: string; viewFileId: string; email: string; role: MemberRole }) {
  await removeMember(drive, o);
  await shareWithMember(drive, o);
}

export async function appendOps(drive: SharedDrive, o: { folderId: string; device: DeviceKey; ops: SignedOp[] }) {
  const name = logFileName(o.device.deviceId);
  const existing = (await drive.listChildren(o.folderId)).find((f) => f.name === name);
  if (!existing) {
    const f = await drive.createFile({ name, parent: o.folderId, content: JSON.stringify(o.ops) });
    return { logFileId: f.id };
  }
  const cur = await drive.getFile(existing.id);
  const prev = parseOps(cur.content);
  await drive.updateFile(existing.id, JSON.stringify([...prev, ...o.ops]));
  return { logFileId: existing.id };
}

function parseOps(content: string): SignedOp[] {
  try {
    const v = JSON.parse(content) as unknown;
    return Array.isArray(v) ? (v as SignedOp[]) : [];
  } catch {
    return [];
  }
}

export interface PullResult {
  ops: SignedOp[];
  newPageToken: string;
  tampered: string[];
  restored: string[];
  securityEvents: Array<{ kind: "file_overwritten" | "file_removed"; fileId: string; by?: string }>;
}

/**
 * Pull what changed since pageToken (one changes.list call, plus one read per changed log; about one
 * request a minute while open, far inside Drive's free quota, step 1 (f)). `logOwners` maps a file to
 * the only account that should ever write it; `localCopy` holds this device's last good copy.
 */
export async function pullChanges(
  drive: SharedDrive,
  o: { folderId: string; pageToken: string; localCopy: Map<string, string>; logOwners: Record<string, string> },
): Promise<PullResult> {
  const res = await drive.listChanges(o.pageToken);
  const out: PullResult = { ops: [], newPageToken: res.newStartPageToken, tampered: [], restored: [], securityEvents: [] };
  for (const c of res.changes) {
    const local = o.localCopy.get(c.fileId);
    if (c.removed || !c.file) {
      if (local === undefined && !o.logOwners[c.fileId]) continue;
      out.tampered.push(c.fileId);
      out.securityEvents.push({ kind: "file_removed", fileId: c.fileId });
      if (local !== undefined) {
        const f = await drive.createFile({ name: `restored-${c.fileId}.json`, parent: o.folderId, content: local });
        out.restored.push(f.id);
      }
      continue;
    }
    if (!c.file.parents.includes(o.folderId)) continue;
    const expected = o.logOwners[c.fileId];
    if (expected && c.file.lastModifyingUser !== expected.trim().toLowerCase()) {
      out.tampered.push(c.fileId);
      out.securityEvents.push({ kind: "file_overwritten", fileId: c.fileId, by: c.file.lastModifyingUser });
      if (local !== undefined) {
        await drive.updateFile(c.fileId, local);
        out.restored.push(c.fileId);
        out.ops.push(...parseOps(local));
      }
      continue;
    }
    if (c.file.name.startsWith("log-") || c.file.name.startsWith("restored-")) {
      const f = await drive.getFile(c.fileId);
      out.ops.push(...parseOps(f.content));
    }
  }
  return out;
}

/** The Owner offers the folder to a named Admin; nothing changes until they accept (F-S8-15b). */
export async function handOffFolder(drive: SharedDrive, o: { folderId: string; toEmail: string; nowMs: number }) {
  await drive.offerOwnership(o.folderId, o.toEmail.trim().toLowerCase());
  return { ok: true as const, state: "pending" as const, expiresAtMs: o.nowMs + HANDOFF_TTL_MS };
}

export async function acceptHandOff(drive: SharedDrive, o: { folderId: string }) {
  await drive.acceptOwnership(o.folderId);
  return { ok: true as const };
}
