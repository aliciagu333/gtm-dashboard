/**
 * Workspace deletion (F-S9-05, D561, D562, SEC-45). The order is what makes it safe:
 *   1. typed name and a Google sign-in click in the last 5 minutes, or nothing happens;
 *   2. list Drive first: if Drive does not answer, nothing is touched and a retry is offered;
 *   3. a `deleting` marker, the pepper, the suppression hashes and the erasure log go into the
 *      device keep store, then into Drive's keep files (never an address);
 *   4. every other Drive file (all backup versions, the sending lock) is deleted;
 *   5. the second tab closes its data, the on-device database (with the run log) goes last;
 *   6. sign-out, then the marker is cleared.
 * A failure after step 2 keeps the marker; the next open calls resumeDeletion and finishes.
 */
import type { KvBackend } from "../ai/keystore";
import type { DriveTransport } from "../backup/drive";
import type { PrivateFiles } from "../meetings/private-files";
import type { Db } from "../db/open";
import { recentSignIn, NEEDS_SIGN_IN_MESSAGE, type SignInMoment } from "../auth/step-up";
import { nowMs } from "../clock";
import { driveCall, listDriveFiles, DriveFileError } from "./drive-files";
import {
  KEEP_FILE_NAMES,
  appendDriveErasures,
  appendDriveSuppression,
  openKeepStore,
  readPepper,
  suppressionRows,
  isoSql,
  type KeptErasure,
} from "./keep-store";

export interface DeleteWorkspaceDeps {
  db: Db;
  ws: string;
  typedName: string;
  signIn: SignInMoment;
  drive: DriveTransport;
  keep: KvBackend;
  closeOtherTabs(): Promise<void>;
  dropDatabase(): Promise<void>;
  /** BP-30 (D631): this device's private recording files, removed before the database goes. */
  files?: PrivateFiles;
  signOut(): Promise<void>;
  nowMs?: number;
}

export type DeleteCode = "needs_sign_in" | "name_mismatch" | "drive_unreachable" | "not_finished";
export type DeleteResult = { ok: true } | { ok: false; code: DeleteCode; message: string };

export const DELETE_MESSAGES: Record<DeleteCode, string> = {
  needs_sign_in: NEEDS_SIGN_IN_MESSAGE,
  name_mismatch: "Type the workspace name exactly as shown to confirm.",
  drive_unreachable: "Couldn't reach Google Drive, so nothing was deleted. Try again.",
  not_finished: "Not finished: Google Drive stopped answering partway. It will finish the next time you open the app.",
};
const fail = (code: DeleteCode): DeleteResult => ({ ok: false, code, message: DELETE_MESSAGES[code] });

export async function deleteWorkspace(d: DeleteWorkspaceDeps): Promise<DeleteResult> {
  const r = await d.db.query<{ name: string }>("select name from workspaces where id = $1", [d.ws]);
  const name = r.rows[0]?.name;
  if (!name || d.typedName.trim() !== name.trim()) return fail("name_mismatch");
  if (!recentSignIn(d.signIn)) return fail("needs_sign_in");
  return run(d);
}

/** Finishes a deletion that a marker says was started (called on open; the founder already confirmed). */
export async function resumeDeletion(d: DeleteWorkspaceDeps): Promise<DeleteResult> {
  const kept = await openKeepStore(d.keep).read();
  if (!kept.deleting) return { ok: true };
  return run(d);
}

async function erasuresOf(db: Db): Promise<KeptErasure[]> {
  const r = await db.query<{ h: string; req: string; done: string | null }>(
    `select identifier_hash as h, ${isoSql("requested_at")} as req, ${isoSql("completed_at")} as done from erasure_log`,
  );
  return r.rows.map((x) => ({ hash: x.h, requestedAt: x.req, completedAt: x.done ?? "" }));
}

async function run(d: DeleteWorkspaceDeps): Promise<DeleteResult> {
  // 2. Drive first.
  let files;
  try {
    files = await listDriveFiles(d.drive);
  } catch {
    return fail("drive_unreachable");
  }
  // 3. Marker and kept facts, on the device first (cannot fail halfway on Drive).
  const keep = openKeepStore(d.keep);
  const already = await keep.read();
  if (!already.deleting) await keep.setDeleting({ startedAtMs: d.nowMs ?? nowMs() });
  let pepper = already.pepper;
  try {
    pepper = (await readPepper(d.db)) ?? pepper;
    await keep.addSuppression(await suppressionRows(d.db));
    await keep.addErasures(await erasuresOf(d.db));
  } catch {
    // The database is already gone (a resumed deletion): the keep store has what it held.
  }
  if (pepper) await keep.setPepper(pepper);
  const kept = await keep.read();
  try {
    await appendDriveSuppression(d.drive, kept.suppression, kept.pepper, files);
    if (kept.erasures.length) await appendDriveErasures(d.drive, kept.erasures);
    // 4. Every other Drive file: all backup versions and the sending lock.
    for (const f of await listDriveFiles(d.drive)) {
      if (!KEEP_FILE_NAMES.includes(f.name)) await driveCall(d.drive, { op: "files.delete", fileId: f.id });
    }
  } catch (e) {
    if (e instanceof DriveFileError) return fail("not_finished");
    throw e;
  }
  // 5. The other tab, then the database last; 6. sign-out, then the marker.
  await d.closeOtherTabs();
  if (d.files) for (const name of await d.files.list()) await d.files.del(name);
  await d.dropDatabase();
  await d.signOut();
  await keep.setDeleting(null);
  return { ok: true };
}
