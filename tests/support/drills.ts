// Unlocked test support (D133) for the BP-13b data-safety drills: a "drill world" that wires
// the real modules together with the fakes (fake Gmail from BP-03e, an in-memory Drive
// appDataFolder with faults, a controllable clock) so every drill rehearses a failure end to end
// and asserts on the database and on what Gmail actually received.
//
// This file is the ONE seam between the locked drill assertions and module signatures that did
// not exist when the tests were written (D480). If a real signature differs, adapt it here and
// never in an assertion (D140, D145). Assumed modules and exports:
//   BP-03e  src/lib/send/outbox.ts      queueSend, processSend, reapStaleSending, reconcileSends, getSend
//           src/lib/send/session.ts     startSendSession
//           src/lib/mail/reply-check.ts runReplyCheck
//           src/fakes/gmail.ts          FakeGmail;  tests/support/mail.ts mailRig, gmailToken, ZONE, T0
//   BP-13   src/lib/suppression/suppress.ts   suppress(db, ws, target, reason, { store, nowMs })
//           src/lib/suppression/check.ts      isSuppressed(db, ws, target)
//           src/lib/suppression/drive-file.ts append + mergeOnRestore (called by suppress() and by the launch)
//           src/lib/send/can-send.ts       canSend(db, { sendId, deviceId, nowMs })
//           (tests-ahead/bp-13 calls canSend(db, { stepId, nowMs }); the builder maps sendId -> stepId here only)
//           settings_local.restore_hold       (read through ./restore-hold)
//   BP-13b  src/lib/recovery/launch.ts        openApp(deps), resumeRecovery(deps), restoreVersion(deps, backupId),
//                                              headerStatus(db, { nowMs })
import { openMemoryDb, snapshot, reopen, type Db } from "./db";
import { restoreAndCount } from "./backup";
import { mailRig, ZONE, FOUNDER, type MailRig } from "./mail";
import { Db as DbClass } from "../../src/lib/db/open";
import { PgliteClient, QuotaExceededError, type PgClient } from "../../src/lib/db/client";
import { DriveBackupStore, type DriveTransport } from "../../src/lib/backup/drive";
import { BackupManager, type BackupOutcome } from "../../src/lib/backup/manager";
import type { RestoreDecision } from "../../src/lib/backup/restore-chooser";
import type { SuppressionChecker, SuppressionReason, SuppressionTarget, Suppressor } from "../../src/lib/contracts/suppression";
import { queueSend, processSend, reapStaleSending, reconcileSends, getSend } from "../../src/lib/send/outbox";
import { startSendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { createSuppressionChecker } from "../../src/lib/suppression/check";
import { gateChecks, runGate, GATE_ORDER, GATE_REASONS, type GateChecks, type GateDeps } from "../../src/lib/send/gate";
import { withCode } from "../../src/lib/send/can-send";
import { readSendReadiness, backupSendBlocked } from "../../src/lib/backup/send-readiness";
import { OPERATOR_ON } from "./gate";
import { openApp, resumeRecovery, restoreVersion, headerStatus, type RestoreHold } from "../../src/lib/recovery/launch";
import type { DriveTransport as SuppressionDrive } from "../../src/lib/backup/drive";

/* ------------------------------------------------------------------ modules of unmerged prompts
 * BP-11/BP-13 (suppress, the Drive suppression file, restore_hold) and BP-12a/BP-13 (canSend)
 * build in parallel (D203). They are loaded at run time by path so this seam compiles before they
 * merge; these drill tests are listed in tests/ci-exclusions.json `needsProvider` and run on main
 * once BP-11, BP-12a and BP-13 are passing (D202, D482). Signatures as on tests-ahead/bp-13. */
const SRC = new URL("../../src/lib/", import.meta.url);
async function later<T>(rel: string): Promise<T> {
  return (await import(/* @vite-ignore */ new URL(rel, SRC).href)) as T;
}
interface SuppressMod {
  createSuppressor(db: Db, o: { drive: SuppressionDrive }): Suppressor;
}
interface RestoreHoldMod {
  onRestored(db: Db, o: { backupAtMs: number }): Promise<void>;
  restoreHoldActive(db: Db): Promise<boolean>;
  finishRestoreCatchUp(
    db: Db,
    ws: string,
    o: { searchReplies: (q: { afterMs: number }) => Promise<unknown[]>; drive: SuppressionDrive; nowMs: number },
  ): Promise<{ cleared: boolean }>;
}

/** BP-13's restore hold behind the launch's RestoreRecovery seam (the app wires the same three calls). */
function restoreRecovery(drive: SuppressionDrive): RestoreHold {
  return {
    onRestored: async (db, o) => (await later<RestoreHoldMod>("suppression/restore-hold.ts")).onRestored(db, o),
    active: async (db) => (await later<RestoreHoldMod>("suppression/restore-hold.ts")).restoreHoldActive(db),
    catchUp: async (db, ws, o) =>
      (await later<RestoreHoldMod>("suppression/restore-hold.ts")).finishRestoreCatchUp(db, ws, { ...o, drive }),
  };
}

export const DAY = 86_400_000;
export const HOUR = 3_600_000;
/** RFC 2606 prospects. Outside production these are the only recipients the drills may use (BR-6). */
export const PROSPECTS = ["dana@example.com", "lee@example.com", "sam@example.com"] as const;
export const DRILL_ALLOWLIST: string[] = [...PROSPECTS];

/* ------------------------------------------------------------------ the shapes the drills read */

/** What the app shows and decides when it opens (BP-13b launch, D480). */
export interface LaunchResult {
  /** The live database after the launch (a new one when a backup was restored). */
  db: Db;
  restored: boolean;
  /** The backup that was restored, or null. */
  usedBackupId: string | null;
  decision: RestoreDecision;
  /** Header: the backup chip text and a plain problem line (null when all is well). */
  header: HeaderStatus;
  /** Offered when local data is ahead of / diverged from the newest backup (DB-110). */
  comparison: {
    local: { changeCounter: number; deviceId: string };
    backup: { backupId: string; changeCounter: number; deviceId: string };
  } | null;
  /** Post-restore recovery (BP-13 restore_hold): Gmail search since the backup + Drive suppression merge. */
  recovery: "none" | "pending" | "done";
  /** What is paused (SEC-48, DB-113) and the plain message the founder sees. */
  paused: { sending: boolean; replyChecks: boolean; backups: boolean; message: string | null };
}

export interface HeaderStatus {
  text: string;
  problem: string | null;
}

export type GateResult = { ok: true } | { ok: false; code: string; message: string };

/* ------------------------------------------------------------------ fake Drive with faults */

interface DriveFile {
  id: string;
  name: string;
  bytes: Uint8Array;
  extra: Record<string, unknown>;
}

export interface FaultyDrive {
  transport: DriveTransport;
  files: Map<string, DriveFile>;
  /** Storage full: every create/update answers 403 storageQuotaExceeded (DB-113). */
  full: boolean;
  /** Google disabled our sign-in client: every call answers 401 (SEC-48). */
  disabled: boolean;
  /** Cut the stored bytes of a file at rest (a damaged newest backup, DB-111). */
  truncate(fileId: string): void;
  /** Run `hook` inside the next create, before Drive stores anything (a tab closing mid-upload). */
  onNextCreate(hook: () => Promise<void>): void;
  /** Backup files, oldest first. */
  backupFiles(): DriveFile[];
  liveCalls: number;
}

export class TabClosed extends Error {
  constructor() {
    super("tab closed mid-upload");
    this.name = "TabClosed";
  }
}

export function faultyDrive(): FaultyDrive {
  const files = new Map<string, DriveFile>();
  let seq = 0;
  let nextCreate: (() => Promise<void>) | null = null;
  const d: FaultyDrive = {
    files,
    full: false,
    disabled: false,
    liveCalls: 0,
    truncate(fileId) {
      const f = files.get(fileId);
      if (f) f.bytes = f.bytes.slice(0, Math.floor(f.bytes.length / 2));
    },
    onNextCreate(hook) {
      nextCreate = hook;
    },
    backupFiles() {
      return [...files.values()].filter((f) => f.name.startsWith("backup-"));
    },
    transport: async (req: Record<string, unknown>) => {
      if (d.disabled) return { error: { code: 401, message: "invalid_client", errors: [{ reason: "authError" }] } };
      const op = req.op as string;
      if (op === "files.create" || op === "files.update") {
        if (nextCreate && op === "files.create") {
          const h = nextCreate;
          nextCreate = null;
          await h();
        }
        if (d.full) return { error: { code: 403, message: "quota", errors: [{ reason: "storageQuotaExceeded", domain: "global" }] } };
        if (op === "files.update") {
          const f = files.get(req.fileId as string);
          if (!f) return { error: { code: 404, message: "not found" } };
          f.bytes = (req.bytes as Uint8Array) ?? f.bytes;
          return { id: f.id, name: f.name };
        }
        const id = `drv_${++seq}`;
        const { op: _op, bytes, name, ...extra } = req;
        files.set(id, { id, name: String(name), bytes: bytes as Uint8Array, extra });
        return { id, name, ...extra };
      }
      if (op === "files.get") {
        const f = files.get(req.fileId as string);
        return f ? { data: f.bytes.slice() } : { error: { code: 404, message: "not found" } };
      }
      if (op === "files.list") {
        return { files: [...files.values()].map((f) => ({ id: f.id, name: f.name, ...f.extra })), incompleteSearch: false };
      }
      if (op === "files.delete") {
        files.delete(req.fileId as string);
        return {};
      }
      return { error: { code: 400, message: "unknown op" } };
    },
  };
  return d;
}

/* ------------------------------------------------------------------ the drill world */

export interface DrillWorld {
  rig: MailRig;
  /** The live database of this device (replaced by a wipe, a restore or a reopen). */
  db: Db;
  deviceId: string;
  drive: FaultyDrive;
  store: DriveBackupStore;
  clock: { now: number };
  advance(ms: number): void;
  backupNow(): Promise<BackupOutcome>;
  /** Safari ITP purge / "Delete site data": this browser's database is gone. */
  wipe(): Promise<void>;
  /** The app opens (or reopens) on this device. */
  openApp(): Promise<LaunchResult>;
  /** Retry the post-restore recovery (Gmail search since the backup, Drive suppression merge). */
  resumeRecovery(): Promise<LaunchResult>;
  /** The founder picks a version on "Restore a version" (a chosen, not automatic, restore). */
  restoreVersion(backupId: string): Promise<LaunchResult>;
  header(): Promise<HeaderStatus>;
  restoreHold(): Promise<boolean>;
  canSend(sendId: string): Promise<GateResult>;
  /** Queue an approved email to a prospect (BP-03e outbox row; Message-ID fixed now). */
  queue(to: string, sendKey: string): Promise<{ sendId: string; messageId: string }>;
  /** The gate (canSend), then the outbox worker inside today's send session. */
  trySend(sendId: string): Promise<{ result: string; code?: string }>;
  /** The BP-03e outbox worker alone (crash and concurrency drills, GC-B6). */
  process(sendId: string, db?: Db, deviceId?: string): Promise<{ result: string; code?: string }>;
  reconcile(db?: Db): Promise<void>;
  sendStatus(sendId: string, db?: Db): Promise<string>;
  replyCheck(): Promise<void>;
  /** A prospect replies in the thread of an email we sent. */
  reply(from: string, inReplyTo: string, body: string): void;
  suppressor: Suppressor;
  checker: SuppressionChecker;
  /** Emails Gmail accepted to this address. */
  emailsTo(address: string): number;
  /** Table row counts of this device (what a restore must reproduce). */
  counts(): Promise<Record<string, number>>;
  /** The device's storage is full: every commit from now on throws QuotaExceededError. */
  fillDeviceQuota(): void;
  /** Google disables our sign-in client: token requests, Gmail and Drive all refuse (SEC-48). */
  disableGoogleClient(): void;
  /** A second device that starts from a copy of this one's database (same Drive, same Gmail). */
  secondDevice(deviceId: string): Promise<DrillWorld>;
  /** Close this tab now and reopen it from the bytes it had at `snap` (a crash). */
  crashTo(snap: Blob | File): Promise<void>;
  snapshot(): Promise<Blob | File>;
  close(): Promise<void>;
}

const WRITE_START = /^\s*(insert|update|delete)\b/i;
const WRITE_ANY = /\b(insert|update|delete)\b/i;

function quotaClient(inner: PgClient): PgClient {
  const fail = () => {
    throw new QuotaExceededError("storage full");
  };
  const wrap = (c: PgClient): PgClient => ({
    query: async (sql, params) => {
      if (WRITE_START.exec(sql)) fail();
      return c.query(sql, params);
    },
    exec: async (sql) => {
      if (WRITE_ANY.exec(sql)) fail();
      return c.exec(sql);
    },
    transaction: (fn) => c.transaction((tx) => fn(wrap(tx))),
    close: () => c.close(),
  });
  return wrap(inner);
}

interface Shared {
  /** The one sending lease in the founder's Drive (DB-114): the first device to start sending holds it. */
  lease: { deviceId: string; deviceName: string; heartbeatAtMs: number } | null;
  /** Every database a device opened (wipes, restores, crashes), closed together at the end. */
  opened: Set<Db>;
  rig: MailRig;
  drive: FaultyDrive;
  store: DriveBackupStore;
  clock: { now: number };
  googleDisabled: { on: boolean };
}

/**
 * Raw-send gate adapter (D213). The drills queue a send with no sequence step (queueSend), but
 * BP-12a's canSend gates a step: loading the step is part of most checks. For a raw send this
 * runs, in GATE_ORDER, the checks that do not read the step, through BP-12a's own gateChecks and
 * runGate: operator, sending device (lease, session, verified backup DB-112/113) and restore hold
 * (BP-13, DB-101); then BP-13's suppression checker on the send's recipient, as the gate's
 * suppression check does for a step. The gate itself is unchanged; step-bound checks are BP-12a's
 * and BP-13's own tests. A backup refusal names its reason in the code (refusedForBackup).
 */
const RAW_SEND_CHECKS = ["operator", "sending_device", "restore_hold"] as const;
async function rawSendGate(db: Db, sendId: string, deps: GateDeps): Promise<GateResult> {
  const all = gateChecks(db, `raw-send:${sendId}`, deps);
  const checks = Object.fromEntries(
    GATE_ORDER.map((c) => [c, (RAW_SEND_CHECKS as readonly string[]).includes(c) ? all[c] : () => ({ pass: true as const })]),
  ) as GateChecks;
  const g = await runGate(checks);
  if (!g.ok) {
    // After a restore the device check also refuses (no session or verified backup yet); the
    // drills ask whether the restore hold itself refuses, so it is read on its own as well (D213).
    if (g.check !== "restore_hold") {
      let hold: { pass?: unknown } | undefined;
      try {
        hold = await all.restore_hold();
      } catch {
        hold = { pass: undefined };
      }
      if (hold?.pass !== true) return { ok: false, code: `restore_hold+${g.check}`, message: g.reason };
    }
    const block = g.check === "sending_device" ? backupSendBlocked(deps.backup, deps.nowMs) : { blocked: false };
    const coded = withCode(g);
    const code = block.blocked && block.reason ? `${g.check}:${block.reason}` : coded.ok ? g.check : coded.code;
    return { ok: false, code, message: g.reason };
  }
  const send = (await db.query<{ ws: string; to: string }>("select workspace_id as ws, recipient as to from sends where id = $1", [sendId])).rows[0];
  if (!send) return { ok: false, code: "unknown_send", message: "This email is not in the outbox." };
  if (await createSuppressionChecker(db).isSuppressed(send.ws, { email: send.to })) {
    return { ok: false, code: "suppressed", message: GATE_REASONS.suppression };
  }
  return { ok: true };
}

async function worldOn(shared: Shared, db: Db, deviceId: string): Promise<DrillWorld> {
  const { rig, drive, store, clock } = shared;
  const sessions = new Map<string, unknown>();

  const manager = () =>
    new BackupManager({ db: w.db, store, deviceId, nowMs: () => clock.now, restoreAndCount });

  const launchDeps = () => ({
    db: w.db,
    ws: rig.ws,
    deviceId,
    store,
    gmail: rig.gmail,
    mailboxId: rig.mailboxId,
    nowMs: () => clock.now,
    replaceDb: async (bytes: Uint8Array): Promise<Db> => {
      const next = await reopen(new Blob([bytes as unknown as BlobPart]));
      w.db = next;
      return next;
    },
    requestToken: async () =>
      shared.googleDisabled.on ? { ok: false as const, error: "invalid_client" } : { ok: true as const, token: rig.token },
    restoreAndCount,
    recovery: restoreRecovery(drive.transport),
  });

  async function session(onDb: Db, dev: string) {
    const key = dev;
    if (sessions.has(key)) return sessions.get(key);
    const s = await startSendSession(onDb, rig.ctx, {
      clicked: true,
      // A disabled sign-in client gives no token at all (SEC-48): the session cannot start.
      token: shared.googleDisabled.on ? null : rig.token,
      lease: (shared.lease ??= { deviceId: dev, deviceName: dev, heartbeatAtMs: clock.now }),
      deviceId: dev,
      nowMs: clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    if (!s.ok) return null;
    sessions.set(key, s.session);
    return s.session;
  }

  const workerDeps = (s: unknown) => ({
    gmail: rig.gmail,
    session: s,
    token: shared.googleDisabled.on ? null : rig.token,
    appEnv: "development" as const,
    allowlist: DRILL_ALLOWLIST,
    nowMs: clock.now,
    zone: ZONE,
  });

  const w: DrillWorld = {
    rig,
    db,
    deviceId,
    drive,
    store,
    clock,
    advance(ms) {
      clock.now += ms;
    },
    backupNow: () => manager().backupNow(),
    async wipe() {
      sessions.clear();
      await w.db.close();
      w.db = await openMemoryDb();
    },
    async openApp() {
      const r = (await openApp(launchDeps())) as LaunchResult;
      w.db = r.db;
      return r;
    },
    async resumeRecovery() {
      const r = (await resumeRecovery(launchDeps())) as LaunchResult;
      w.db = r.db;
      return r;
    },
    async restoreVersion(backupId) {
      const r = (await restoreVersion(launchDeps(), backupId)) as LaunchResult;
      w.db = r.db;
      return r;
    },
    header: async () => (await headerStatus(w.db, { nowMs: clock.now })) as HeaderStatus,
    restoreHold: async () => (await later<RestoreHoldMod>("suppression/restore-hold.ts")).restoreHoldActive(w.db),
    async canSend(sendId) {
      return rawSendGate(w.db, sendId, {
        operator: OPERATOR_ON(clock.now),
        deviceId,
        lease: shared.lease ?? null,
        session: ((await session(w.db, deviceId)) ?? null) as GateDeps["session"],
        token: shared.googleDisabled.on ? null : (rig.token as GateDeps["token"]),
        backup: await readSendReadiness(w.db),
        zone: ZONE,
        signedInEmail: FOUNDER,
        nowMs: clock.now,
      });
    },
    async queue(to, sendKey) {
      const q = await queueSend(w.db, { ws: rig.ws, mailboxId: rig.mailboxId, to, subject: "Hello", text: "Hi there", sendKey }, { nowMs: clock.now });
      return { sendId: q.sendId, messageId: q.messageId };
    },
    async trySend(sendId) {
      const gate = await w.canSend(sendId);
      if (!gate.ok) return { result: "gate_refused", code: gate.code };
      return w.process(sendId);
    },
    async process(sendId, onDb = w.db, dev = deviceId) {
      const s = await session(onDb, dev);
      const out = (await processSend(onDb, sendId, workerDeps(s) as never)) as { result: string; code?: string };
      return out;
    },
    async reconcile(onDb = w.db) {
      await reapStaleSending(onDb, { currentSessionId: null, nowMs: clock.now });
      await reconcileSends(onDb, rig.gmail, { nowMs: clock.now });
    },
    sendStatus: async (sendId, onDb = w.db) => (await getSend(onDb, sendId)).status as string,
    async replyCheck() {
      await runReplyCheck(w.db, rig.mailboxId, { gmail: rig.gmail, nowMs: clock.now });
    },
    reply(from, inReplyTo, body) {
      rig.fake.deliver({ from, to: FOUNDER, subject: "Re: Hello", body, inReplyTo, atMs: clock.now });
    },
    suppressor: {
      suppress: async (ws: string, target: SuppressionTarget, reason: SuppressionReason) =>
        (await later<SuppressMod>("suppression/suppress.ts")).createSuppressor(w.db, { drive: drive.transport }).suppress(ws, target, reason),
    },
    checker: {
      isSuppressed: (ws: string, target: SuppressionTarget) => createSuppressionChecker(w.db).isSuppressed(ws, target),
    },
    emailsTo: (address) =>
      (rig.fake.messages as Array<{ labelIds: string[]; headers: Record<string, string> }>).filter(
        (m) => m.labelIds.includes("SENT") && (m.headers.to ?? "").toLowerCase().includes(address.toLowerCase()),
      ).length,
    async counts() {
      const out: Record<string, number> = {};
      const tables = await w.db.query<{ t: string }>(
        "select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
      );
      for (const { t } of tables.rows) {
        // Bookkeeping, not the founder's data: backup/device records, write-once keys, the change
        // counter, and BP-13's restore_hold row that every restore adds (D482).
        if (["backups", "devices", "diagnostics", "idempotency_keys", "app_meta", "schema_version", "schema_migrations"].includes(t)) continue;
        const where = t === "settings_local" ? " where name <> 'restore_hold'" : "";
        const r = await w.db.query<{ n: number }>(`select count(*)::int as n from "${t}"${where}`);
        out[t] = Number(r.rows[0].n);
      }
      return out;
    },
    fillDeviceQuota() {
      w.db = new DbClass(quotaClient(w.db.raw), w.db.migrateResult);
    },
    disableGoogleClient() {
      shared.googleDisabled.on = true;
      drive.disabled = true;
      rig.fake.revoke();
    },
    async secondDevice(dev) {
      const copy = await reopen(await snapshot(w.db));
      return worldOn(shared, copy, dev);
    },
    async crashTo(snap) {
      sessions.clear();
      w.db = await reopen(snap);
    },
    snapshot: () => snapshot(w.db),
    async close() {
      for (const d of [...shared.opened, w.db]) await d.close().catch(() => {});
      shared.opened.clear();
    },
  };
  // Remember every database this device ever used, so close() leaves no PGlite instance running.
  let current = w.db;
  Object.defineProperty(w, "db", {
    get: () => current,
    set: (d: Db) => {
      shared.opened.add(current);
      current = d;
    },
    enumerable: true,
  });
  return w;
}

/** A device with the founder's Gmail connected, an empty Drive and the clock at T0. */
export async function drillWorld(): Promise<DrillWorld> {
  const rig = await mailRig();
  const drive = faultyDrive();
  const googleDisabled = { on: false };
  const store = new DriveBackupStore({
    transport: drive.transport,
    getToken: () => (googleDisabled.on ? null : rig.token),
    nowMs: () => rig.clock.now,
  });
  const clock = rig.clock;
  // Keep the token valid for the whole drill (days pass on the fake clock): sign-in is not what is drilled here.
  const rigToken = { ...rig.token };
  Object.defineProperty(rig, "token", {
    get: () => ({ ...rigToken, expiresAtMs: clock.now + HOUR }),
    configurable: true,
  });
  return worldOn({ lease: null, opened: new Set(), rig, drive, store, clock, googleDisabled }, rig.db, "laptop");
}

/** True when the gate refused because of the post-restore hold (BP-13 restore_hold). */
export function refusedForRestoreHold(g: GateResult): boolean {
  return !g.ok && g.code.search(/restore/i) >= 0;
}

/** True when the gate refused because of the backup rule (DB-112 pending, DB-113 stale, none). */
export function refusedForBackup(g: GateResult): boolean {
  return !g.ok && g.code.search(/backup/i) >= 0;
}

/** A plain message: words a founder can act on, with no raw error names, codes or stack text. */
export function isPlainMessage(s: string | null | undefined): boolean {
  if (!s || s.trim().length < 12) return false;
  return s.search(/(Error\b|Exception|QuotaExceeded|DOMException|invalid_client|\b40[13]\b|\b50\d\b|stack|undefined|null|\{|\})/) < 0;
}

export { PgliteClient };
