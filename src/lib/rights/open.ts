/**
 * The one open path (DB-98, DB-101, D562): open the database, merge the keep store and Drive's
 * keep files and replay every erasure, and only then hand the database to the screens. A
 * deletion marker left by an interrupted workspace deletion is reported so the app finishes it.
 */
import type { KvBackend } from "../ai/keystore";
import type { DriveTransport } from "../backup/drive";
import type { Db } from "../db/open";
import { applyKeepOnOpen, openKeepStore } from "./keep-store";

export interface OpenWorkspaceDeps {
  open(): Promise<Db>;
  keep: KvBackend;
  drive: DriveTransport | null;
  onReady(db: Db): Promise<void> | void;
}

export async function openWorkspace(d: OpenWorkspaceDeps): Promise<{ db: Db; merged: number; replayed: number; resumeDeletion: boolean }> {
  const db = await d.open();
  const { merged, replayed } = db.readOnly ? { merged: 0, replayed: 0 } : await applyKeepOnOpen(db, { keep: d.keep, drive: d.drive });
  const resumeDeletion = (await openKeepStore(d.keep).read()).deleting !== null;
  await d.onReady(db);
  return { db, merged, replayed, resumeDeletion };
}
