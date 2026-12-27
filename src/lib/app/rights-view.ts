/**
 * BP-23 "Your data" page wiring: export everything, delete the workspace, and per-person
 * requests, over the real modules in src/lib/rights. Loaded on demand (UI-92). Every action
 * needs a Google sign-in click in the last 5 minutes (SEC-45); the time is kept in memory only.
 */
import type { Db } from "../db/open";
import type { KvBackend } from "../ai/keystore";
import type { DriveTransport } from "../backup/drive";
import { exportWorkspace, chooseExportMode, USE_CHROME_MESSAGE } from "../rights/export";
import { deleteWorkspace, resumeDeletion } from "../rights/delete-workspace";
import { logDsr, listDsr, completeDsr, type DsrRow, type DsrType } from "../rights/dsr";
import { nowMs } from "../clock";
import type { ByteSink } from "../rights/zip";
import { withBackupLock } from "../backup/auto";
import type { PrivateFiles } from "../meetings/private-files";
import { recentSignIn, NEEDS_SIGN_IN_MESSAGE } from "../auth/step-up";

export interface RightsDeps {
  db: Db;
  ws: string;
  drive: DriveTransport;
  keep: KvBackend;
  /** When the founder last clicked "Sign in with Google" in this tab (memory only), or null. */
  signedInAtMs(): number | null;
  backupNow(): Promise<{ ok: boolean; backupId?: string }>;
  closeOtherTabs(): Promise<void>;
  dropDatabase(): Promise<void>;
  signOut(): Promise<void>;
  /** This device's recordings, and its safety copies (D274): both hold people's data. */
  files(): Promise<PrivateFiles | null>;
  clearSafetyCopies(): Promise<void>;
  /** Saves a finished file (a download link in every browser). */
  save(name: string, blob: Blob): void;
  /** Chromium's File System Access: a file on disk to stream into (null when not available or cancelled). */
  pickSink?: () => Promise<ByteSink | null>;
}

export type RightsOutcome = { ok: true; message: string } | { ok: false; needsSignIn?: boolean; message: string };

let idem = 0;
const key = (what: string) => `${what}:${nowMs()}:${++idem}`;
const moment = (d: RightsDeps) => ({ signedInAtMs: d.signedInAtMs(), nowMs: nowMs() });

export function createRightsApi(d: RightsDeps) {
  const ctx = { role: "owner" as const, ws: d.ws, actorId: null };
  const deletion = async (typedName: string) => ({
    db: d.db,
    ws: d.ws,
    typedName,
    signIn: moment(d),
    drive: d.drive,
    keep: d.keep,
    files: (await d.files()) ?? undefined,
    closeOtherTabs: d.closeOtherTabs,
    dropDatabase: async () => {
      await d.clearSafetyCopies();
      await d.dropDatabase();
    },
    signOut: d.signOut,
  });
  return {
    async workspaceName(): Promise<string> {
      const r = await d.db.query<{ name: string }>("select name from workspaces where id = $1", [d.ws]);
      return r.rows[0]?.name ?? "";
    },

    async exportAll(): Promise<RightsOutcome> {
      const size = await d.db.query<{ n: number }>("select coalesce(sum(pg_total_relation_size(c.oid)), 0)::float8 as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r'");
      const mode = chooseExportMode({ hasFileSystemAccess: Boolean(d.pickSink), estimatedBytes: Number(size.rows[0].n) });
      if (mode === "use_chrome") return { ok: false, message: USE_CHROME_MESSAGE };
      const signIn = moment(d);
      if (!recentSignIn(signIn)) return { ok: false, needsSignIn: true, message: NEEDS_SIGN_IN_MESSAGE };
      const sink = mode === "stream" && d.pickSink ? await d.pickSink() : null;
      const r = sink
        ? await exportWorkspace(d.db, { ws: d.ws, signIn, mode: "stream", sink })
        : await exportWorkspace(d.db, { ws: d.ws, signIn, mode: "blob" });
      if (!r.ok) return { ok: false, needsSignIn: r.code === "needs_sign_in", message: r.message };
      if ("blob" in r && r.blob) d.save("gtm-export.zip", r.blob as Blob);
      return { ok: true, message: "Your export is ready and downloaded." };
    },

    async deleteAll(typedName: string): Promise<RightsOutcome> {
      // Under the backup lock (D273): no automatic backup may put data back into Drive meanwhile.
      const r = await withBackupLock(async () => deleteWorkspace(await deletion(typedName)));
      if (r.ok) return { ok: true, message: "Deleted — only the do-not-email list was kept, so nobody who opted out is ever contacted again." };
      return { ok: false, needsSignIn: r.code === "needs_sign_in", message: r.message };
    },

    /** Finishes a deletion that was cut off; true when the workspace is gone now. */
    async finishDeletion(): Promise<boolean> {
      return (await withBackupLock(async () => resumeDeletion(await deletion("")))).ok;
    },

    list(): Promise<DsrRow[]> {
      return listDsr(d.db, d.ws);
    },

    async log(email: string, type: DsrType): Promise<RightsOutcome> {
      const r = await logDsr(d.db, ctx, { email, type, idempotencyId: key("dsr.log"), nowMs: nowMs() });
      return r.ok ? { ok: true, message: "Request logged. It is due in 30 days." } : { ok: false, message: r.message };
    },

    async complete(requestId: string): Promise<RightsOutcome> {
      // Under the backup lock, so a backup begun before the erasure can't land in Drive after it.
      const r = await withBackupLock(() => completeDsr(d.db, ctx, {
        requestId,
        signIn: moment(d),
        drive: d.drive,
        keep: d.keep,
        backup: verifiedBackup(d.db, d.backupNow),
        idempotencyId: key("dsr.complete"),
        nowMs: nowMs(),
      }));
      // The copies on this device still hold the person (D274), whether or not Drive answered.
      if (r.ok) await d.clearSafetyCopies();
      if (!r.ok) return { ok: false, needsSignIn: r.code === "needs_sign_in", message: r.message };
      const data = r.data as { status: string; message: string } | null;
      return data?.status === "done" ? { ok: true, message: `Done. ${data.message}` } : { ok: false, message: data?.message ?? "Not finished. Try again." };
    },
  };
}
export type RightsApi = ReturnType<typeof createRightsApi>;

/** A fresh backup, and whether it was verified and which Drive file holds it. */
export function verifiedBackup(db: Db, backupNow: () => Promise<{ ok: boolean; backupId?: string }>) {
  return {
    takeAndVerify: async (): Promise<{ verified: boolean; fileId: string | null }> => {
      const b = await backupNow();
      if (!b.ok || !b.backupId) return { verified: false, fileId: null };
      const row = await db.query<{ f: string | null; v: boolean }>(
        "select drive_file_id as f, verified_at is not null as v from backups where backup_id = $1",
        [b.backupId],
      );
      return { verified: row.rows[0]?.v === true, fileId: row.rows[0]?.f ?? null };
    },
  };
}
