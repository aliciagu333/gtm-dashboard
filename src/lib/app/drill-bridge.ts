/**
 * BP-13b data-safety drills in the browser (D482). Test-only: loaded with import() only when
 * Playwright set `drill: true` in window.__GTM_E2E__, never in a production build. It gives the
 * app a fake Google Drive and a fake Gmail that keep their state outside IndexedDB (Drive bytes
 * in Cache Storage, everything else in localStorage keys starting "gtm-drill:"), so wiping the
 * site's databases (a Safari purge) leaves "Google" intact, as it would be. It also exposes
 * window.__GTM_DRILL__, which the drills in tests/drills/ call to act and to read the database.
 * Every action goes through the app's real modules; nothing here sends to a real address.
 */
import { FakeGmail, type FakeFault, type FakeGmailState, type FakeOp } from "@/fakes/gmail";
import type { DriveTransport } from "@/lib/backup/drive";
import type { GmailTransport } from "@/lib/mail/gmail";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { Db } from "@/lib/db/open";
import { QuotaExceededError, PgliteClient, type PgClient } from "@/lib/db/client";
import { openDatabase } from "@/lib/db/open";
import type { BackupManager } from "@/lib/backup/manager";
import { nowMs } from "@/lib/clock";
import { applyDrillClock } from "@/lib/app/fakes-bridge";
import { provider } from "@/lib/contracts/providers";
import type { SuppressionReason } from "@/lib/contracts/suppression";
import { connectMailbox, getActiveMailbox } from "@/lib/mail/mailbox";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession, type SendSession } from "@/lib/send/session";
import { GMAIL_SCOPES, SIGNIN_SCOPES } from "@/lib/auth/scopes";
import type { GoogleToken } from "@/lib/auth/token";
import { readBackupMeta, backupMeta } from "@/lib/backup/manager";
import { GATE_ORDER, GATE_REASONS, gateChecks, runGate, type GateChecks, type GateDeps } from "@/lib/send/gate";
import { withCode } from "@/lib/send/can-send";
import { backupSendBlocked, readSendReadiness } from "@/lib/backup/send-readiness";
import { createSuppressionChecker } from "@/lib/suppression/check";
import type { OperatorCheck } from "@/lib/ops/operator-status";

const KEY = {
  clock: "gtm-drill:clock",
  drive: "gtm-drill:drive",
  gmail: "gtm-drill:gmail",
  lease: "gtm-drill:lease",
  disabled: "gtm-drill:google-disabled",
  staged: "gtm-drill:staged",
};
const CACHE = "gtm-drill-drive";
const ZONE = "UTC";
/** RFC 2606 prospects: outside production the only recipients a drill may use (BR-6). */
const ALLOWLIST = ["dana@example.com", "lee@example.com", "sam@example.com"];

const readJson = <T>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));


/* ------------------------------------------------------------------ fake Drive that outlives a purge */

interface DriveFileMeta {
  id: string;
  name: string;
  appProperties?: Record<string, string>;
}
interface DriveState {
  seq: number;
  files: DriveFileMeta[];
  full: boolean;
  interruptNext: boolean;
}

function driveState(): DriveState {
  return readJson<DriveState>(KEY.drive, { seq: 0, files: [], full: false, interruptNext: false });
}

async function putBytes(id: string, bytes: Uint8Array): Promise<void> {
  const c = await caches.open(CACHE);
  await c.put(`/drill-drive/${id}`, new Response(bytes as unknown as BodyInit));
}
async function getBytes(id: string): Promise<Uint8Array | null> {
  const c = await caches.open(CACHE);
  const r = await c.match(`/drill-drive/${id}`);
  return r ? new Uint8Array(await r.arrayBuffer()) : null;
}

function driveTransport(): DriveTransport {
  return async (req: Record<string, unknown>) => {
    if (localStorage.getItem(KEY.disabled)) return { error: { code: 401, message: "invalid_client" } };
    const st = driveState();
    const op = req.op as string;
    if (op === "files.create") {
      if (st.interruptNext) {
        // The tab closes in the middle of the upload: nothing reaches Drive.
        writeJson(KEY.drive, { ...st, interruptNext: false });
        location.reload();
        return new Promise(() => undefined);
      }
      if (st.full) return { error: { code: 403, message: "quota", errors: [{ reason: "storageQuotaExceeded", domain: "global" }] } };
      const id = `drill_${st.seq + 1}`;
      await putBytes(id, req.bytes as Uint8Array);
      const meta: DriveFileMeta = { id, name: String(req.name), appProperties: req.appProperties as Record<string, string> | undefined };
      writeJson(KEY.drive, { ...st, seq: st.seq + 1, files: [...st.files, meta] });
      return { id, name: meta.name, appProperties: meta.appProperties };
    }
    if (op === "files.get") {
      const b = await getBytes(String(req.fileId));
      return b ? { data: b } : { error: { code: 404, message: "not found" } };
    }
    if (op === "files.list") return { files: st.files, incompleteSearch: false };
    if (op === "files.update") {
      if (st.full) return { error: { code: 403, message: "quota", errors: [{ reason: "storageQuotaExceeded", domain: "global" }] } };
      await putBytes(String(req.fileId), req.bytes as Uint8Array);
      return { id: req.fileId };
    }
    if (op === "files.delete") {
      writeJson(KEY.drive, { ...st, files: st.files.filter((f) => f.id !== req.fileId) });
      return {};
    }
    return { error: { code: 400, message: "unknown op" } };
  };
}

/* ------------------------------------------------------------------ fake Gmail that outlives a purge */

function gmailFake(address: string): FakeGmail {
  const fake = new FakeGmail({ address, nowMs });
  const saved = readJson<FakeGmailState | null>(KEY.gmail, null);
  if (saved) fake.load(saved);
  return fake;
}

/** Every call reads the shared mailbox first and saves it after, so tabs and reloads see one Gmail. */
function gmailTransport(fake: FakeGmail): GmailTransport {
  const inner = fake.transport() as unknown as GmailTransport;
  return async (req) => {
    const saved = readJson<FakeGmailState | null>(KEY.gmail, null);
    if (saved) fake.load(saved);
    try {
      return await inner(req);
    } finally {
      writeJson(KEY.gmail, fake.snapshot());
    }
  };
}

/* ------------------------------------------------------------------ the bridge */

export interface DrillFakes {
  drive: DriveTransport;
  gmail: GmailTransport;
  fake: FakeGmail;
  googleDisabled: () => boolean;
  gmailToken: () => GoogleToken;
}

export function drillFakes(address: string): DrillFakes {
  const fake = gmailFake(address);
  const scopes = [...new Set([...SIGNIN_SCOPES, ...GMAIL_SCOPES])];
  return {
    drive: driveTransport(),
    gmail: gmailTransport(fake),
    fake,
    googleDisabled: () => !!localStorage.getItem(KEY.disabled),
    gmailToken: () => ({ accessToken: "ya29.e2e-drill", scopes, email: address, expiresAtMs: nowMs() + 3_600_000 }),
  };
}

/** Drill 2 setup: the newest backup in Drive is re-uploaded as if made on another device from that older version. */
export async function stageOlderBackupFrom(device: string): Promise<void> {
  if (localStorage.getItem(KEY.staged)) return;
  const st = driveState();
  const metas = st.files.map((f) => ({ f, m: readBackupMeta(f.appProperties) })).filter((x) => x.m !== null);
  const newest = metas[metas.length - 1];
  if (!newest || !newest.m) return;
  const bytes = await getBytes(newest.f.id);
  if (!bytes) return;
  const id = `drill_${st.seq + 1}`;
  await putBytes(id, bytes);
  const m = { ...newest.m, backupId: `bk_${newest.m.changeCounter}_${nowMs()}_${device}`, parentBackupId: newest.m.backupId, createdAtMs: nowMs(), deviceId: device };
  writeJson(KEY.drive, { ...st, seq: st.seq + 1, files: [...st.files, { id, name: `backup-${device}.enc`, appProperties: backupMeta(m) }] });
  localStorage.setItem(KEY.staged, "1");
}

export interface BridgeDeps {
  fakes: DrillFakes;
  getDb: () => Db;
  ws: string;
  address: string;
  manager: () => BackupManager | null;
  /** The page refreshes its chip and launch notes after a drill action. */
  refresh: () => Promise<void>;
  /** Tokens are renewed after the clock moves (sign-in is not what the drills test). */
  renewTokens: () => void;
  /** The app's latest operator status check (what the real send gate reads), or null before it has one. */
  operator: () => Promise<OperatorCheck | null>;
}

/**
 * Raw-send gate (D213, D218), the browser twin of tests/support/drills.ts rawSendGate. The drills
 * queue a send with no sequence step (queueSend), and BP-12a's gate loads the step in most checks,
 * so a raw send runs, in GATE_ORDER and through BP-12a's own gateChecks and runGate, the checks that
 * do not read a step: operator, sending device (this bridge's lease and session, a verified backup
 * within 24 h, DB-112/113) and BP-13's restore hold (DB-101); then BP-13's suppression checker on the
 * recipient, as the gate's suppression check does for a step. After a restore the device check also
 * refuses, so the hold is read on its own as well. A backup refusal names its reason in the code.
 */
const RAW_SEND_CHECKS: readonly string[] = ["operator", "sending_device", "restore_hold"];
async function rawSendGate(db: Db, sendId: string, deps: GateDeps): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const all = gateChecks(db, `raw-send:${sendId}`, deps);
  const checks = Object.fromEntries(GATE_ORDER.map((c) => [c, RAW_SEND_CHECKS.includes(c) ? all[c] : () => ({ pass: true as const })])) as GateChecks;
  const g = await runGate(checks);
  if (!g.ok) {
    if (g.check !== "restore_hold") {
      const hold = await Promise.resolve()
        .then(() => all.restore_hold())
        .catch(() => ({ pass: undefined }));
      if (hold.pass !== true) return { ok: false, code: `restore_hold+${g.check}`, message: g.reason };
    }
    const block = g.check === "sending_device" ? backupSendBlocked(deps.backup, deps.nowMs) : { blocked: false as const };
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

const ctxOf = (ws: string) => ({ role: "owner" as const, ws, actorId: null });

function quotaFull(inner: PgClient): PgClient {
  const fail = (): never => {
    throw new QuotaExceededError("storage full");
  };
  const wrap = (c: PgClient): PgClient => ({
    query: async (sql, params) => (/^\s*(insert|update|delete)\b/i.exec(sql) ? fail() : c.query(sql, params)),
    exec: async (sql) => (/\b(insert|update|delete)\b/i.exec(sql) ? fail() : c.exec(sql)),
    transaction: (fn) => c.transaction((tx) => fn(wrap(tx))),
    close: () => c.close(),
  });
  const outer = wrap(inner) as PgClient & { dump?: () => Promise<Blob | File> };
  const dump = (inner as Partial<PgliteClient>).dump;
  if (dump) outer.dump = () => dump.call(inner);
  return outer;
}

async function ensureMailbox(d: BridgeDeps): Promise<string> {
  const db = d.getDb();
  const m = await getActiveMailbox(db);
  if (m) return m.id;
  const r = await connectMailbox(db, ctxOf(d.ws), { address: d.address, scopesGranted: d.fakes.gmailToken().scopes, nowMs: nowMs() });
  if (!r.ok || !r.data) throw new Error("drill: Gmail could not be connected");
  return r.data.mailboxId;
}

export async function installDrillBridge(d: BridgeDeps): Promise<void> {
  const gmail = () =>
    new GmailAdapter({ transport: d.fakes.gmail, getToken: () => (d.fakes.googleDisabled() ? null : d.fakes.gmailToken()), nowMs });
  const sessions = new Map<string, SendSession | null>();

  async function session(db: Db, deviceId: string, mailboxId: string): Promise<SendSession | null> {
    if (sessions.has(deviceId)) return sessions.get(deviceId) ?? null;
    // One sending lease in the founder's Drive (DB-114): the first device to start sending holds it.
    const lease = readJson<{ deviceId: string; deviceName: string; heartbeatAtMs: number } | null>(KEY.lease, null) ?? {
      deviceId,
      deviceName: deviceId,
      heartbeatAtMs: nowMs(),
    };
    writeJson(KEY.lease, lease);
    const s = await startSendSession(db, ctxOf(d.ws), {
      clicked: true,
      token: d.fakes.googleDisabled() ? null : d.fakes.gmailToken(),
      lease,
      deviceId,
      nowMs: nowMs(),
      zone: ZONE,
      gmail: gmail(),
      mailboxId,
    });
    // A session that could not start (e.g. no verified backup yet) is tried again next time.
    if (s.ok) sessions.set(deviceId, s.session);
    return s.ok ? s.session : null;
  }

  // Tabs of one device send only under the leader lock (DB-107, src/lib/db/tabs.ts), so two tabs
  // never both pass the Gmail Sent check before either has sent. Another device has no shared lock:
  // the Drive lease (DB-114) is what stops it.
  async function process(db: Db, sendId: string, deviceId: string) {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    if (!locks) return processUnlocked(db, sendId, deviceId);
    return locks.request(`gtm-leader:send:${deviceId}`, () => processUnlocked(db, sendId, deviceId));
  }

  async function processUnlocked(db: Db, sendId: string, deviceId: string) {
    const mailboxId = (await getActiveMailbox(db))?.id ?? "";
    const s = await session(db, deviceId, mailboxId);
    return processSend(db, sendId, {
      gmail: gmail(),
      session: s,
      token: d.fakes.googleDisabled() ? null : d.fakes.gmailToken(),
      appEnv: "development",
      allowlist: ALLOWLIST,
      nowMs: nowMs(),
      zone: ZONE,
    });
  }

  const sentTo = (address: string) =>
    d.fakes.fake.messages.filter((m) => m.labelIds.includes("SENT") && (m.headers.to ?? "").toLowerCase().includes(address.toLowerCase())).length;
  const syncGmail = () => {
    const saved = readJson<FakeGmailState | null>(KEY.gmail, null);
    if (saved) d.fakes.fake.load(saved);
  };
  const saveGmail = () => writeJson(KEY.gmail, d.fakes.fake.snapshot());

  const bridge = {
    async query(sql: string, params: unknown[] = []) {
      return (await d.getDb().query(sql, params)).rows;
    },
    async advance(ms: number) {
      writeJson(KEY.clock, readJson<number>(KEY.clock, 0) + ms);
      applyDrillClock();
      d.renewTokens();
    },
    async queue(to: string, sendKey: string) {
      const mailboxId = await ensureMailbox(d);
      const q = await queueSend(d.getDb(), { ws: d.ws, mailboxId, to, subject: "Hello", text: "Hi there", sendKey }, { nowMs: nowMs() });
      return { sendId: q.sendId, messageId: q.messageId };
    },
    async trySend(sendId: string) {
      const db = d.getDb();
      const deviceId = "this-device";
      const mailboxId = (await getActiveMailbox(db))?.id ?? "";
      const token = d.fakes.googleDisabled() ? null : d.fakes.gmailToken();
      const g = await rawSendGate(db, sendId, {
        operator: await d.operator(),
        deviceId,
        lease: readJson(KEY.lease, null),
        session: await session(db, deviceId, mailboxId),
        token,
        backup: await readSendReadiness(db),
        zone: ZONE,
        signedInEmail: token?.email ?? "",
        nowMs: nowMs(),
      });
      if (!g.ok) return { result: "gate_refused", code: g.code };
      return { result: (await process(db, sendId, deviceId)).result };
    },
    async processSend(sendId: string) {
      return { result: (await process(d.getDb(), sendId, "this-device")).result };
    },
    async backupNow() {
      const m = d.manager();
      if (!m) return { ok: false, code: "not_ready" };
      const out = await m.backupNow();
      await d.refresh();
      return out.ok ? { ok: true } : { ok: false, code: out.code };
    },
    async suppress(email: string, reason: string) {
      await provider("suppression-write").suppress(d.ws, { email }, reason as SuppressionReason);
    },
    gmail: {
      async sendCount() {
        syncGmail();
        return d.fakes.fake.sendCount();
      },
      async sentTo(address: string) {
        syncGmail();
        return sentTo(address);
      },
      async sentWithMessageId(messageId: string) {
        syncGmail();
        return d.fakes.fake.sentWithMessageId(messageId).length;
      },
      async deliverReply(from: string, inReplyTo: string, body: string) {
        syncGmail();
        d.fakes.fake.deliver({ from, to: d.address, subject: "Re: Hello", body, inReplyTo, atMs: nowMs() });
        saveGmail();
      },
      async failNext(op: FakeOp, fault: FakeFault, times = 1) {
        syncGmail();
        d.fakes.fake.failNext(op, fault, times);
        saveGmail();
      },
    },
    drive: {
      async backupCount() {
        return driveState().files.filter((f) => readBackupMeta(f.appProperties) !== null).length;
      },
      async truncateNewestBackup() {
        const files = driveState().files.filter((f) => readBackupMeta(f.appProperties) !== null);
        const last = files[files.length - 1];
        const b = last ? await getBytes(last.id) : null;
        if (last && b) await putBytes(last.id, b.slice(0, Math.floor(b.length / 2)));
      },
      async setFull(on: boolean) {
        writeJson(KEY.drive, { ...driveState(), full: on });
      },
      async interruptNextUpload() {
        writeJson(KEY.drive, { ...driveState(), interruptNext: true });
      },
    },
    secondDevice: {
      /** Another device: a copy of this database from the newest backup, on the same Drive and Gmail. */
      async processSend(deviceId: string, sendId: string) {
        const files = driveState().files.filter((f) => readBackupMeta(f.appProperties) !== null);
        const last = files[files.length - 1];
        const bytes = last ? await getBytes(last.id) : null;
        if (!bytes) return { result: "no_backup" };
        const other = await openDatabase(await PgliteClient.loadFromDump(new Blob([bytes as unknown as BlobPart])));
        try {
          return { result: (await process(other, sendId, deviceId)).result };
        } finally {
          await other.close();
        }
      },
    },
    async disableGoogleClient() {
      localStorage.setItem(KEY.disabled, "1");
      syncGmail();
      d.fakes.fake.revoke();
      saveGmail();
    },
    async fillDeviceQuota() {
      const db = d.getDb() as unknown as { raw: PgClient };
      Object.defineProperty(db, "raw", { value: quotaFull(db.raw), configurable: true });
    },
  };
  (window as unknown as { __GTM_DRILL__?: unknown }).__GTM_DRILL__ = bridge;
}
