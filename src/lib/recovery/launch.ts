/**
 * What the app does when it opens (BP-13b, ARCHITECTURE_V2_INTEGRITY §3, D482). In order:
 * 1. Google refuses our sign-in client (SEC-48): sending, reply checks and backups pause with a
 *    plain message; local data stays readable; nothing is restored or written.
 * 2. Find the backups from Google Drive itself (a purged browser has no local list), each with
 *    the metadata it was uploaded with, and decide with chooseRestore (DB-110): restore only when
 *    this browser is empty or a proven ancestor; otherwise keep local and offer a comparison.
 * 3. Restore: newest first; a backup whose bytes do not match its checksum is skipped and the one
 *    before it is used, and the header says so (DB-111). Every restore, automatic or chosen, sets
 *    BP-13's restore hold and runs one post-restore catch-up (a Gmail search since the backup's
 *    time plus the Drive suppression merge); sending waits until it finishes (DB-101, DB-103).
 * 4. A backup left `pending` by a tab closed mid-upload is marked interrupted and run again, and
 *    sending waits until it verifies (DB-112).
 * Nothing here sends an email.
 */
import type { Db } from "../db/open";
import type { DriveBackupStore } from "../backup/drive";
import { BackupManager, readBackupMeta, type BackupMeta } from "../backup/manager";
import { chooseRestore, type BackupRef, type LocalState, type RestoreDecision } from "../backup/restore-chooser";
import { chipStatus, relativeAgo } from "../backup/chip";
import { sha256Hex } from "../backup/crypto";
import type { GmailAdapter } from "../mail/gmail";
import { addressOf } from "../mail/mime";
import { hasFounderWork } from "./founder-work";

import type { FoundReply, SearchReplies, RestoreHold } from "../contracts/restore-hold";
export type { FoundReply, SearchReplies, RestoreHold } from "../contracts/restore-hold";

export type TokenAnswer = { ok: true; token: unknown } | { ok: false; error: string };

export interface LaunchDeps {
  db: Db;
  ws: string;
  deviceId: string;
  store: DriveBackupStore;
  gmail: GmailAdapter;
  mailboxId: string;
  nowMs: () => number;
  /** Replace the live database with these bytes and return it (throws if they do not open). */
  replaceDb: (bytes: Uint8Array) => Promise<Db>;
  requestToken: () => Promise<TokenAnswer>;
  /** Restore a dump into a throwaway database and count its rows (the backup test-restore). */
  restoreAndCount: (bytes: Uint8Array) => Promise<Record<string, number>>;
  /** BP-13's restore hold (contract restore-hold, D483). */
  recovery: RestoreHold;
}

export interface HeaderStatus {
  text: string;
  problem: string | null;
}

export interface Paused {
  sending: boolean;
  replyChecks: boolean;
  backups: boolean;
  message: string | null;
}

export interface Comparison {
  local: { changeCounter: number; deviceId: string };
  backup: { backupId: string; changeCounter: number; deviceId: string };
}

export interface LaunchResult {
  db: Db;
  restored: boolean;
  usedBackupId: string | null;
  decision: RestoreDecision;
  header: HeaderStatus;
  comparison: Comparison | null;
  recovery: "none" | "pending" | "done";
  paused: Paused;
  /** False when Google Drive couldn't be read, so nobody knows yet whether there is work to bring back. */
  driveRead?: boolean;
}

/** Google errors that mean our shared sign-in client was disabled, not a founder problem (SEC-48). */
const CLIENT_DISABLED = /invalid_client|unauthorized_client|disabled_client|deleted_client/;

export const CLIENT_DISABLED_MESSAGE =
  "Google has turned off sign-in for this app for now, so sending, reply checks and backups are paused. " +
  "Everything on this device is safe and you can still read it. We'll pick up again as soon as Google turns it back on.";

const NOT_PAUSED: Paused = { sending: false, replyChecks: false, backups: false, message: null };

/** Plain words for the newest failed backup attempt (shown under the header chip). */
const PROBLEM: Record<string, string> = {
  quota_full: "Your Google Drive is full, so backups can't be saved. Free up space in Drive, then back up again.",
  token_expired: "Your Google sign-in needs a click to renew before the next backup. Click Fix next to Not backed up.",
  offline: "We couldn't reach Google Drive for the last backup. We'll try again when you're online.",
  not_found: "Your last backup wasn't found in Google Drive. We'll make a new one.",
  drive_error: "Google Drive had a problem with the last backup. We'll try again shortly.",
  truncated: "Your last backup couldn't be checked, so it doesn't count. We'll try again; your earlier backup is still safe.",
  checksum_mismatch: "Your last backup couldn't be checked, so it doesn't count. We'll try again; your earlier backup is still safe.",
  row_count_mismatch: "Your last backup couldn't be checked, so it doesn't count. We'll try again; your earlier backup is still safe.",
  interrupted: "Your last backup was cut off when the tab closed. A new one runs now, and sending waits until it's saved.",
  damaged: "Your newest backup in Google Drive was damaged, so we restored the one before it. A fresh backup runs next.",
};
const CHOSEN_UNREADABLE = "That backup couldn't be read from Google Drive, so nothing on this device was changed. Pick another version.";
const PROBLEM_FALLBACK = "Your last backup didn't finish. We'll try again shortly; your earlier backup is still safe.";

const RESUME_ATTEMPTS = 3;
const SEARCH_MARGIN_MS = 10 * 60_000;

/* ------------------------------------------------------------------ header */

export async function headerStatus(db: Db, o: { nowMs: number }): Promise<HeaderStatus> {
  const current = await db.changeCounter();
  const v = await db.query<{ change_counter: string; verified_ms: string; created_ms: string }>(
    `select change_counter, extract(epoch from verified_at) * 1000 as verified_ms, extract(epoch from created_at) * 1000 as created_ms
     from backups where status = 'verified' and verified_at is not null order by change_counter desc, created_at desc limit 1`,
  );
  const last = v.rows[0];
  const chip = chipStatus(
    {
      currentChangeCounter: current,
      lastVerifiedChangeCounter: last ? Number(last.change_counter) : null,
      lastVerifiedAtMs: last ? Number(last.verified_ms) : null,
      saving: false,
    },
    o.nowMs,
  );
  const f = await db.query<{ failure_code: string | null }>(
    `select failure_code from backups where status = 'failed' and created_at >= coalesce(
       (select max(created_at) from backups where status = 'verified'), to_timestamp(0))
     order by created_at desc limit 1`,
  );
  const code = f.rows[0]?.failure_code ?? null;
  const problem = f.rows.length ? (code && PROBLEM[code]) || PROBLEM_FALLBACK : null;
  return { text: chip.text, problem };
}

/* ------------------------------------------------------------------ the post-restore search */

/** The Gmail search the restore hold waits for: every message received since the backup's time. */
export function gmailSearchReplies(gmail: GmailAdapter): SearchReplies {
  return async ({ afterMs }) => {
    const after = Math.floor((afterMs - SEARCH_MARGIN_MS) / 1000);
    const found = await gmail.search(`(in:inbox OR in:spam) after:${after}`, 500, { complete: true });
    if (!found.ok) throw new Error(found.code);
    const out: FoundReply[] = [];
    for (const ref of found.data) {
      const m = await gmail.getMessage(ref.id, "full");
      if (!m.ok) throw new Error(m.code);
      if (m.data.labelIds.includes("SENT")) continue;
      out.push({
        personEmail: addressOf(m.data.headers.from ?? ""),
        subject: m.data.headers.subject ?? "",
        text: m.data.bodyText ?? m.data.snippet,
        receivedAtMs: m.data.internalDateMs,
      });
    }
    return out;
  };
}


/** One catch-up attempt. Any failure (Gmail down, Drive unreadable, device storage full) leaves the hold on. */
async function catchUpOnce(deps: LaunchDeps, db: Db): Promise<boolean> {
  try {
    const r = await deps.recovery.catchUp(db, deps.ws, { searchReplies: gmailSearchReplies(deps.gmail), nowMs: deps.nowMs() });
    return r.cleared;
  } catch {
    // Gmail down, the Drive file unreadable, or this device's storage full: the hold stays on.
    return false;
  }
}

/* ------------------------------------------------------------------ backups in Drive */

interface Candidate {
  ref: BackupRef;
  meta: BackupMeta;
  fileId: string;
}

async function driveBackups(store: DriveBackupStore): Promise<Candidate[] | null> {
  const l = await store.list();
  if (!l.ok) return null;
  const out: Candidate[] = [];
  for (const f of l.value.files) {
    const meta = readBackupMeta(f.appProperties);
    if (!meta) continue;
    out.push({
      meta,
      fileId: f.id,
      ref: {
        backupId: meta.backupId,
        changeCounter: meta.changeCounter,
        deviceId: meta.deviceId,
        parentBackupId: meta.parentBackupId,
        // Verified again on download (checksum), so a damaged file is skipped there (DB-111).
        verified: true,
        createdAtMs: meta.createdAtMs,
        driveFileId: f.id,
      },
    });
  }
  // Newest first: higher change counter, then later time; at a tie a backup made on top of the
  // other (its parent) is the newer one.
  return out.sort(
    (a, b) =>
      b.meta.changeCounter - a.meta.changeCounter ||
      b.meta.createdAtMs - a.meta.createdAtMs ||
      (a.meta.parentBackupId === b.meta.backupId ? -1 : b.meta.parentBackupId === a.meta.backupId ? 1 : 0),
  );
}

/** Every backup in the founder's Drive, newest first, whichever browser made it; null when Drive can't be read. */
export async function listVersions(store: DriveBackupStore): Promise<{ backupId: string; createdAtMs: number }[] | null> {
  const found = await driveBackups(store);
  return found?.map((c) => ({ backupId: c.meta.backupId, createdAtMs: c.meta.createdAtMs })) ?? null;
}

async function localState(db: Db, deviceId: string): Promise<LocalState> {
  const changeCounter = await db.changeCounter();
  const r = await db.query<{ backup_id: string }>(
    "select backup_id from backups where status = 'verified' order by change_counter desc, created_at desc limit 1",
  );
  const any = await db.query<{ n: number }>("select count(*)::int as n from backups");
  return {
    empty: Number(any.rows[0].n) === 0 && (changeCounter === 0 || !(await hasFounderWork(db))),
    changeCounter,
    deviceId,
    lastBackupId: r.rows[0]?.backup_id ?? null,
  };
}

/** The verified bytes of a backup, or null when Drive cannot give them or they do not match. */
async function fetchVerified(store: DriveBackupStore, c: Candidate): Promise<Uint8Array | null> {
  const d = await store.download(c.fileId);
  if (!d.ok || !d.value.bytes) return null;
  return (await sha256Hex(d.value.bytes)) === c.meta.checksum ? d.value.bytes : null;
}

async function recordRef(db: Db, meta: BackupMeta, fileId: string, status: "verified" | "failed", code: string | null): Promise<void> {
  await db.writeInfra(`restore-ref:${status}:${meta.backupId}`, async (tx) => {
    await tx.query(
      `insert into backups (backup_id, change_counter, device_id, parent_backup_id, checksum, schema_version, drive_file_id, status, failure_code, verified_at, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               case when $8 = 'verified' then to_timestamp($10::double precision / 1000.0) else null end,
               to_timestamp($10::double precision / 1000.0))
       on conflict (backup_id) do update set status = excluded.status, failure_code = excluded.failure_code,
         verified_at = excluded.verified_at, drive_file_id = excluded.drive_file_id`,
      [meta.backupId, meta.changeCounter, meta.deviceId, meta.parentBackupId, meta.checksum, meta.schemaVersion, fileId, status, code, meta.createdAtMs],
    );
  });
}

/** Restore the first candidate whose bytes verify; damaged newer ones are recorded as failed. */
async function restoreFrom(deps: LaunchDeps, candidates: Candidate[]): Promise<{ db: Db; used: Candidate; damaged: Candidate[] } | null> {
  const damaged: Candidate[] = [];
  for (const c of candidates) {
    const bytes = await fetchVerified(deps.store, c);
    if (!bytes) {
      damaged.push(c);
      continue;
    }
    let db: Db;
    try {
      db = await deps.replaceDb(bytes);
    } catch (e) {
      // Nothing is wrong with the backup; this browser couldn't be changed (D275).
      if (["OtherTabsOpen", "RestoreNotFinished"].includes((e as Error)?.name)) throw e;
      damaged.push(c);
      continue;
    }
    return { db, used: c, damaged };
  }
  return null;
}

async function afterRestore(deps: LaunchDeps, r: { db: Db; used: Candidate; damaged: Candidate[] }, decision: RestoreDecision): Promise<LaunchResult> {
  const { db, used } = r;
  // The hold first, before anything else is written: if this tab dies now, sending is still held (DB-101).
  await deps.recovery.onRestored(db, { backupAtMs: used.meta.createdAtMs });
  await recordRef(db, used.meta, used.fileId, "verified", null);
  for (const d of r.damaged) await recordRef(db, d.meta, d.fileId, "failed", "damaged");
  // Attempts the restored copy still lists as pending were cut off on the device that made them.
  await new BackupManager({ db, store: deps.store, deviceId: deps.deviceId, nowMs: deps.nowMs, restoreAndCount: deps.restoreAndCount }).markInterrupted();
  const cleared = await catchUpOnce(deps, db);
  const header = await headerStatus(db, { nowMs: deps.nowMs() });
  return {
    db,
    restored: true,
    usedBackupId: used.meta.backupId,
    decision,
    header: { text: `Restored from backup (${relativeAgo(used.meta.createdAtMs, deps.nowMs())})`, problem: header.problem },
    comparison: null,
    recovery: cleared ? "done" : "pending",
    paused: NOT_PAUSED,
  };
}

function clientDisabled(deps: LaunchDeps, db: Db): LaunchResult {
  return {
    db,
    restored: false,
    usedBackupId: null,
    decision: { action: "keep_local", reason: "no_verified_backup" },
    header: { text: "Paused", problem: CLIENT_DISABLED_MESSAGE },
    comparison: null,
    recovery: "none",
    paused: { sending: true, replyChecks: true, backups: true, message: CLIENT_DISABLED_MESSAGE },
  };
}

async function recoveryState(deps: LaunchDeps, db: Db): Promise<"none" | "pending"> {
  try {
    return (await deps.recovery.active(db)) ? "pending" : "none";
  } catch {
    return "pending";
  }
}

/* ------------------------------------------------------------------ the three entry points */

export async function openApp(deps: LaunchDeps): Promise<LaunchResult> {
  const db = deps.db;
  const t = await deps.requestToken();
  if (!t.ok && CLIENT_DISABLED.exec(t.error) !== null) return clientDisabled(deps, db);

  const local = await localState(db, deps.deviceId);
  const listed = await driveBackups(deps.store);
  const candidates = listed ?? [];
  const decision = chooseRestore(
    local,
    candidates.map((c) => c.ref),
  );

  if (decision.action === "restore") {
    // An ancestor restores only the newest; an empty browser falls back to the one before (DB-111).
    const pool = decision.reason === "local_empty" ? candidates : candidates.slice(0, 1);
    const r = await restoreFrom(deps, pool);
    if (r) return afterRestore(deps, r, decision);
  }

  let comparison: Comparison | null = null;
  // Work saved since this device's own newest backup is no conflict: the next backup takes it (D273).
  const newest = candidates[0]?.meta;
  if (decision.action === "ask" && newest && newest.backupId !== local.lastBackupId && newest.backupId !== (await keptOver(db))) {
    comparison = {
      local: { changeCounter: local.changeCounter, deviceId: deps.deviceId },
      backup: { backupId: newest.backupId, changeCounter: newest.changeCounter, deviceId: newest.deviceId },
    };
  }

  // DB-112: a backup cut off by a closed tab runs again now; sending waits until it verifies.
  const manager = new BackupManager({ db, store: deps.store, deviceId: deps.deviceId, nowMs: deps.nowMs, restoreAndCount: deps.restoreAndCount });
  if ((await manager.markInterrupted()) > 0) await manager.backupNow();

  return {
    db,
    restored: false,
    usedBackupId: null,
    decision,
    header: await headerStatus(db, { nowMs: deps.nowMs() }),
    comparison,
    recovery: await recoveryState(deps, db),
    paused: NOT_PAUSED,
    driveRead: listed !== null,
  };
}

/** Retry the post-restore catch-up (a few quick tries, or `attempts`); the hold clears only when it finishes. */
export async function resumeRecovery(deps: LaunchDeps, attempts = RESUME_ATTEMPTS): Promise<LaunchResult> {
  const db = deps.db;
  let state: "none" | "pending" | "done" = await recoveryState(deps, db);
  for (let i = 0; state === "pending" && i < attempts; i++) {
    if (await catchUpOnce(deps, db)) state = "done";
  }
  return {
    db,
    restored: false,
    usedBackupId: null,
    decision: { action: "keep_local", reason: "up_to_date" },
    header: await headerStatus(db, { nowMs: deps.nowMs() }),
    comparison: null,
    recovery: state,
    paused: NOT_PAUSED,
  };
}

/**
 * "Keep this device's work" after a comparison: this device's data becomes the newest version, so
 * the question is not asked again at every sign-in (D273). The other version stays in Drive.
 */
export async function keepThisDevice(db: Db, over: { backupId: string | null; changeCounter: number }, atMs: number): Promise<void> {
  await db.writeInfra(`keep-this-device:${atMs}`, async (tx) => {
    await tx.query("update app_meta set value = (greatest(value::bigint, $1::bigint) + 1)::text where name = 'change_counter'", [over.changeCounter]);
    await tx.query(
      "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
      [KEPT_OVER, JSON.stringify(over.backupId)],
    );
  });
}

/** settings_local: the backup the founder already chose this device's work over. */
const KEPT_OVER = "restore.kept_over";
async function keptOver(db: Db): Promise<string | null> {
  const r = await db.query<{ v: string | null }>("select value #>> '{}' as v from settings_local where name = $1", [KEPT_OVER]);
  return r.rows[0]?.v ?? null;
}

/** "Restore a version": the founder chose this backup. Same checks and the same hold as an automatic restore. */
export async function restoreVersion(deps: LaunchDeps, backupId: string): Promise<LaunchResult> {
  const candidates = (await driveBackups(deps.store)) ?? [];
  const chosen = candidates.filter((c) => c.meta.backupId === backupId);
  const decision: RestoreDecision = { action: "restore", reason: "local_is_ancestor" };
  const r = chosen.length ? await restoreFrom(deps, chosen) : null;
  if (r) {
    // The founder's pick is now the newest version; otherwise the next open puts the newest backup back.
    await keepThisDevice(r.db, candidates[0].meta, deps.nowMs());
    return afterRestore(deps, r, decision);
  }
  return {
    db: deps.db,
    restored: false,
    usedBackupId: null,
    decision: { action: "keep_local", reason: "no_verified_backup" },
    header: { ...(await headerStatus(deps.db, { nowMs: deps.nowMs() })), problem: CHOSEN_UNREADABLE },
    comparison: null,
    recovery: await recoveryState(deps, deps.db),
    paused: NOT_PAUSED,
  };
}
