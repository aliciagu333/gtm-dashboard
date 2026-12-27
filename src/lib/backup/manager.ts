/**
 * Backup manager (ARCHITECTURE_V2_INTEGRITY §3, "it saves"). On "Back up now" (and, in the
 * app, 60 s after a change and on tab hide) it dumps the database, uploads to the Drive
 * appDataFolder, reads it back, checksum-matches it, test-restores it into a throwaway
 * database and compares row counts; only then does the backup count as verified (DB-111).
 * A failed attempt is recorded as pending and the previous verified backup stays current.
 * Retention keeps the last 20 plus one per day for 30 days.
 */
import { assertRealDb } from "../sample/guard";
import type { Db } from "../db/open";
import { PgliteClient } from "../db/client";
import type { DriveBackupStore } from "./drive";
import { rowCountsMatch, verifyBackup } from "./verify";
import { sha256Hex, blobToBytes } from "./crypto";
import { chipStatus, type ChipStatus } from "./chip";
import type { BackupRef } from "./restore-chooser";

const COUNTED_TABLES = ["workspaces", "memberships", "settings_local", "audit_log", "diagnostics", "backups", "devices"];
const KEEP_RECENT = 20;
const SNAPSHOT_TRIES = 4;
const KEEP_DAILY_DAYS = 30;

export interface ManagerDeps {
  db: Db;
  store: DriveBackupStore;
  deviceId: string;
  nowMs: () => number;
  /** Restore a dump into a throwaway database and count its rows (the test-restore step). */
  restoreAndCount: (bytes: Uint8Array) => Promise<Record<string, number>>;
}

export interface BackupOutcome {
  ok: boolean;
  code?: string;
  backupId?: string;
}

interface RecordInput {
  backupId: string;
  changeCounter: number;
  parentBackupId: string | null;
  checksum: string;
  schemaVersion: number;
  createdAtMs: number;
}

/** What a backup file in Drive says about itself (Drive appProperties are strings). */
export interface BackupMeta {
  backupId: string;
  changeCounter: number;
  parentBackupId: string | null;
  checksum: string;
  schemaVersion: number;
  createdAtMs: number;
  deviceId: string;
}

export function backupMeta(m: BackupMeta): Record<string, string> {
  return {
    gtmBackupId: m.backupId,
    gtmChangeCounter: String(m.changeCounter),
    gtmParent: m.parentBackupId ?? "",
    gtmChecksum: m.checksum,
    gtmSchema: String(m.schemaVersion),
    gtmCreatedAt: String(m.createdAtMs),
    gtmDevice: m.deviceId,
  };
}

/** The metadata of a Drive backup file, or null for a file that is not one of ours. */
export function readBackupMeta(p: Record<string, string> | undefined): BackupMeta | null {
  if (!p || !p.gtmBackupId || !p.gtmChecksum) return null;
  const changeCounter = Number(p.gtmChangeCounter);
  const createdAtMs = Number(p.gtmCreatedAt);
  if (!Number.isFinite(changeCounter) || !Number.isFinite(createdAtMs)) return null;
  return {
    backupId: p.gtmBackupId,
    changeCounter,
    parentBackupId: p.gtmParent ? p.gtmParent : null,
    checksum: p.gtmChecksum,
    schemaVersion: Number(p.gtmSchema) || 0,
    createdAtMs,
    deviceId: p.gtmDevice ?? "",
  };
}

export class BackupManager {
  constructor(private readonly deps: ManagerDeps) {
    // BP-24 (D571): sample data never reaches a backup.
    assertRealDb(deps.db, "A backup");
    assertRealDb(deps.db.raw, "A backup");
  }

  private async countRows(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const t of COUNTED_TABLES) {
      const r = await this.deps.db.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      counts[t] = Number(r.rows[0].n);
    }
    return counts;
  }

  private async latestBackupId(): Promise<string | null> {
    const r = await this.deps.db.query<{ backup_id: string }>(
      "select backup_id from backups order by change_counter desc, created_at desc limit 1",
    );
    return r.rows.length ? r.rows[0].backup_id : null;
  }

  /** The attempt is a row before anything leaves the device, so a tab closed mid-upload leaves
   * it `pending` and sending waits for a new verified backup (DB-112, BP-13b D482). */
  private async begin(row: RecordInput): Promise<void> {
    await this.deps.db.writeInfra(`backup:${row.backupId}`, async (tx) => {
      await tx.query(
        `insert into backups (backup_id, change_counter, device_id, parent_backup_id, checksum, schema_version, status, created_at)
         values ($1, $2, $3, $4, $5, $6, 'pending', to_timestamp($7::double precision / 1000.0))`,
        [row.backupId, row.changeCounter, this.deps.deviceId, row.parentBackupId, row.checksum, row.schemaVersion, row.createdAtMs],
      );
    });
  }

  private async fail(backupId: string, code: string, driveFileId: string | null): Promise<void> {
    await this.deps.db.writeInfra(`backup-failed:${backupId}`, async (tx) => {
      await tx.query("update backups set status = 'failed', failure_code = $2, drive_file_id = coalesce($3, drive_file_id) where backup_id = $1", [
        backupId,
        code,
        driveFileId,
      ]);
    });
  }

  private async verified(backupId: string, driveFileId: string, atMs: number): Promise<void> {
    await this.deps.db.writeInfra(`backup-verified:${backupId}`, async (tx) => {
      await tx.query(
        "update backups set status = 'verified', failure_code = null, drive_file_id = $2, verified_at = to_timestamp($3::double precision / 1000.0) where backup_id = $1",
        [backupId, driveFileId, atMs],
      );
    });
  }

  /** An attempt left `pending` by a closed tab or a crash: marked failed so a new one can run. */
  async markInterrupted(): Promise<number> {
    const r = await this.deps.db.query<{ backup_id: string }>("select backup_id from backups where status = 'pending'");
    for (const { backup_id } of r.rows) await this.fail(backup_id, "interrupted", null);
    return r.rows.length;
  }

  /**
   * The copy, with the change counter and row counts it holds (D273). The founder keeps working
   * while it is made, so it is taken again when anything was written meanwhile; the last try keeps
   * the counter from before the copy, so a later change never reads as backed up.
   */
  private async snapshot(): Promise<{ bytes: Uint8Array; changeCounter: number; declaredRowCounts: Record<string, number> }> {
    for (let attempt = 1; ; attempt++) {
      const changeCounter = await this.deps.db.changeCounter();
      const declaredRowCounts = await this.countRows();
      const bytes = await blobToBytes((await (this.deps.db.raw as PgliteClient).dump()) as Blob);
      const still = (await this.deps.db.changeCounter()) === changeCounter && rowCountsMatch(declaredRowCounts, await this.countRows());
      if (still || attempt === SNAPSHOT_TRIES) return { bytes, changeCounter, declaredRowCounts };
    }
  }

  async backupNow(): Promise<BackupOutcome> {
    const { db, store, nowMs } = this.deps;
    const { bytes, changeCounter, declaredRowCounts } = await this.snapshot();
    const checksum = await sha256Hex(bytes);
    const schemaVersion = await db.schemaVersion();
    const parentBackupId = await this.latestBackupId();
    const createdAtMs = nowMs();
    const backupId = `bk_${changeCounter}_${createdAtMs}_${this.deps.deviceId}`;
    const name = `backup-${String(changeCounter).padStart(6, "0")}-${createdAtMs}.enc`;

    await this.begin({ backupId, changeCounter, parentBackupId, checksum, schemaVersion, createdAtMs });
    const meta = backupMeta({ backupId, changeCounter, parentBackupId, checksum, schemaVersion, createdAtMs, deviceId: this.deps.deviceId });
    const up = await store.upload(name, bytes, meta);
    if (!up.ok) {
      await this.fail(backupId, up.code, null);
      return { ok: false, code: up.code };
    }

    const down = await store.download(up.value.fileId);
    if (!down.ok) {
      await this.fail(backupId, down.code, up.value.fileId);
      return { ok: false, code: down.code };
    }

    const actualChecksum = await sha256Hex(down.value.bytes);
    let restoredRowCounts: Record<string, number> = {};
    let restoreThrew = false;
    try {
      restoredRowCounts = await this.deps.restoreAndCount(down.value.bytes);
    } catch {
      restoreThrew = true;
    }
    const truncated = restoreThrew || down.value.bytes.length < bytes.length;

    const v = verifyBackup({ declaredChecksum: checksum, actualChecksum, declaredRowCounts, restoredRowCounts, truncated });
    if (!v.verified) {
      await this.fail(backupId, v.reason ?? "unverified", up.value.fileId);
      return { ok: false, code: v.reason };
    }

    await this.verified(backupId, up.value.fileId, nowMs());
    await this.prune();
    return { ok: true, backupId };
  }

  async listVerified(): Promise<BackupRef[]> {
    const r = await this.deps.db.query<{
      backup_id: string;
      change_counter: string;
      device_id: string;
      parent_backup_id: string | null;
      created_ms: string;
      verified: boolean;
      drive_file_id: string | null;
    }>(
      `select backup_id, change_counter, device_id, parent_backup_id,
              extract(epoch from created_at) * 1000 as created_ms,
              (verified_at is not null) as verified, drive_file_id
       from backups where verified_at is not null order by change_counter desc, created_at desc`,
    );
    return r.rows.map((x) => ({
      backupId: x.backup_id,
      changeCounter: Number(x.change_counter),
      deviceId: x.device_id,
      parentBackupId: x.parent_backup_id,
      createdAtMs: Number(x.created_ms),
      verified: true,
      driveFileId: x.drive_file_id ?? undefined,
    }));
  }

  async chip(): Promise<ChipStatus> {
    const current = await this.deps.db.changeCounter();
    const r = await this.deps.db.query<{ change_counter: string; verified_ms: string }>(
      `select change_counter, extract(epoch from verified_at) * 1000 as verified_ms
       from backups where verified_at is not null order by change_counter desc, created_at desc limit 1`,
    );
    const lastVerifiedChangeCounter = r.rows.length ? Number(r.rows[0].change_counter) : null;
    const lastVerifiedAtMs = r.rows.length ? Number(r.rows[0].verified_ms) : null;
    return chipStatus({ currentChangeCounter: current, lastVerifiedChangeCounter, lastVerifiedAtMs, saving: false }, this.deps.nowMs());
  }

  /** Keep the last 20 verified backups plus one per day for 30 days; prune the rest. */
  async prune(): Promise<string[]> {
    const verified = await this.listVerified(); // newest first
    const keep = new Set<string>();
    verified.slice(0, KEEP_RECENT).forEach((b) => keep.add(b.backupId));
    const seenDay = new Set<number>();
    const cutoff = this.deps.nowMs() - KEEP_DAILY_DAYS * 86_400_000;
    for (const b of verified) {
      if (b.createdAtMs < cutoff) continue;
      const day = Math.floor(b.createdAtMs / 86_400_000);
      if (!seenDay.has(day)) {
        seenDay.add(day);
        keep.add(b.backupId);
      }
    }
    const pruned: string[] = [];
    for (const b of verified) {
      if (keep.has(b.backupId)) continue;
      if (b.driveFileId) await this.deps.store.remove(b.driveFileId);
      await this.deps.db.writeInfra(`prune:${b.backupId}`, async (tx) => {
        await tx.query("delete from backups where backup_id = $1", [b.backupId]);
      });
      pruned.push(b.backupId);
    }
    return pruned;
  }
}
