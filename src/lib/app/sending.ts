/**
 * Settings → Sending controller (BP-03e, client-only, loaded with import()). Wires the Gmail
 * adapter (real www.googleapis.com, or the in-browser fake under Playwright) to the founder's
 * database and keeps the screen's state: capture health, Reply watcher, send session, and sends
 * Gmail could not confirm. It runs the reply check on open (watcher labels first), every 60 s
 * while open, and before each send; on open it also reaps sends a closed tab left mid-send and
 * reconciles them by Message-ID in Sent (JOB-08, GC-B6). Every write goes through the library
 * functions, which use the one action wrapper or the exactly-once write path (BR-3).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { GoogleToken } from "@/lib/auth/token";
import { needsRenewal } from "@/lib/auth/token";
import type { Lease } from "@/lib/backup/lease";
import { upsertDevice } from "@/lib/backup/devices";
import { GmailAdapter, gmailFetchTransport, gmailSetupProblem, type GmailTransport } from "@/lib/mail/gmail";
import { interpretGmailConsent } from "@/lib/mail/consent";
import { connectMailbox, getActiveMailbox, type MailboxRow } from "@/lib/mail/mailbox";
import { captureHealth, type CaptureView } from "@/lib/mail/capture";
import { runReplyCheck, type CapturedReply } from "@/lib/mail/reply-check";
import { readWatcher, confirmWatcher, watcherStatus, type WatcherState } from "@/lib/mail/watcher";
import { startSendSession, sessionAllows, type SendSession } from "@/lib/send/session";
import { readOperatorStatus, operatorAllows, operatorBlockMessage, type OperatorCheck } from "@/lib/ops/operator-status";
import { reapStaleSending, reconcileSends, unconfirmedSends, type SendRow } from "@/lib/send/outbox";
import { decideUnknownSend, type DispatchDeps } from "@/lib/send/dispatch";
import { sendBlockers, type SendBlocker } from "@/lib/send/gate";
import { lowerDailyCap, rampCap, HARD_CAP } from "@/lib/send/caps";
import { readSendReadiness, type SendReadiness } from "@/lib/backup/send-readiness";

export interface SendingState {
  mailbox: MailboxRow | null;
  capture: CaptureView;
  watcher: { state: WatcherState; words: string; lastRunMs: number | null };
  unconfirmed: SendRow[];
  session: SendSession | null;
  /** "Start sending", "Keep sending", or null when a session is active. */
  sessionAction: "start" | "keep" | null;
  /** This tab has no fresh Google access for Gmail (after a reload or after about an hour). */
  needsGoogle: boolean;
  /** Set when the operator flag (GC-I2, public/status.json) stopped or refused sending. */
  operatorMessage: string | null;
  /** BP-12a SEND.cap.lower: the mailbox's daily limit and the most the ramp allows today. */
  limit: { cap: number; max: number } | null;
}

export interface SendingDeps {
  db: Db;
  ctx: ActionContext;
  getToken: () => GoogleToken | null;
  nowMs: () => number;
  zone: string;
  deviceId: string;
  deviceName: string;
  /** The site this build runs on; real prospect email only on production (BR-6). */
  appEnv?: "development" | "staging" | "production";
  /** Test recipients allowed outside production (tooling/test-recipients.json). */
  allowlist?: string[];
  /** Under Playwright: the fake Gmail transport. Otherwise the real fetch transport is used. */
  transport?: GmailTransport;
  notify?: (r: CapturedReply) => void;
  /** The operator flag reader (GC-I2). Defaults to fetching /status.json (no-store). */
  readOperator?: () => Promise<OperatorCheck>;
}

export class SendingController {
  readonly gmail: GmailAdapter;
  private session: SendSession | null = null;
  /** The last operator-flag check (GC-I2); a running session needs one from the last 60 s. */
  private operator: OperatorCheck | null = null;
  /** The operator's words after the flag refused or stopped sending, until a start succeeds. */
  private operatorMessage: string | null = null;
  private readonly d: SendingDeps;

  constructor(d: SendingDeps) {
    this.d = d;
    this.gmail = new GmailAdapter({ transport: d.transport ?? gmailFetchTransport(), getToken: d.getToken, nowMs: d.nowMs });
  }

  async state(): Promise<SendingState> {
    if (!this.operator) {
      // On open: read the flag once so an "off" flag shows on the Sending panel before any click.
      const first = await this.checkOperator();
      if (!first.ok) this.operatorMessage = first.message;
    }
    // A running session needs an "on" operator check from the last 60 s (GC-I2): a stale one is
    // read again now, and off or unreachable stops the session.
    if (this.session && !operatorAllows(this.operator, this.d.nowMs())) await this.recheckOperator();
    const now = this.d.nowMs();
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    const w = watcherStatus(mailbox?.watcherLastRunAtMs ?? null, now);
    const token = this.d.getToken();
    const gate = sessionAllows(this.session, token, { nowMs: now, zone: this.d.zone, operator: this.session ? this.operator : undefined });
    return {
      mailbox,
      capture: captureHealth(mailbox, now),
      watcher: { ...w, lastRunMs: mailbox?.watcherLastRunAtMs ?? null },
      unconfirmed: mailbox ? await unconfirmedSends(this.d.db) : [],
      session: gate.ok ? this.session : null,
      sessionAction: gate.ok ? null : this.session && gate.code === "KEEP_SENDING" ? "keep" : "start",
      needsGoogle: !!mailbox && (!token || needsRenewal(token, now)),
      operatorMessage: this.operatorMessage,
      limit: mailbox ? await this.limit(mailbox.id) : null,
    };
  }

  /** The last operator-flag check (GC-I2), for the status strip (BP-12b); null = not read yet. */
  operatorCheck(): OperatorCheck | null {
    return this.operator;
  }

  private async limit(mailboxId: string): Promise<{ cap: number; max: number } | null> {
    const r = await this.d.db.query<{ cap: number; clean: number }>("select daily_cap as cap, clean_days as clean from mailboxes where id = $1", [mailboxId]);
    if (!r.rows.length) return null;
    const max = Math.min(HARD_CAP, rampCap(Number(r.rows[0].clean)));
    return { cap: Math.min(Number(r.rows[0].cap), max), max };
  }

  /** The latest verified backup (DB-113) and any pending attempt (DB-112): sending waits for both. */
  private async backupReadiness(): Promise<SendReadiness> {
    return readSendReadiness(this.d.db);
  }

  /** Who holds the sending lock now, without taking it (DB-114). */
  private async currentLease(): Promise<Lease | null> {
    const r = await this.d.db.query<{ device_id: string; name: string; last_seen: unknown }>(
      "select device_id, name, last_seen from devices where holds_send_lock order by last_seen desc limit 1",
    );
    if (!r.rows.length) return null;
    const seen = r.rows[0].last_seen as { getTime?: () => number } | string;
    const at = typeof seen === "string" ? Date.parse(seen) : (seen.getTime?.() ?? this.d.nowMs());
    return { deviceId: r.rows[0].device_id, deviceName: r.rows[0].name, heartbeatAtMs: at };
  }

  /** "Nothing can send yet": every missing precondition by name (GC-A7). */
  async blockers(): Promise<SendBlocker[]> {
    return sendBlockers(this.d.db, {
      ws: this.d.ctx.ws,
      deviceId: this.d.deviceId,
      lease: await this.currentLease(),
      backup: await this.backupReadiness(),
      nowMs: this.d.nowMs(),
    });
  }

  /** Today's list: the gate's missing items, only while an approved email waits to go out. */
  async todayBlockers(): Promise<SendBlocker[]> {
    const r = await this.d.db.query<{ n: number }>(
      "select count(*)::int as n from sequence_steps where workspace_id = $1 and channel = 'email' and status in ('approved','scheduled','preflight','blocked')",
      [this.d.ctx.ws],
    );
    if (Number(r.rows[0]?.n ?? 0) === 0) return [];
    return this.blockers();
  }

  /** What the send gate reads from this tab (BP-12a canSend). */
  async gateDeps(): Promise<DispatchDeps> {
    const token = this.d.getToken();
    return {
      operator: this.operator,
      deviceId: this.d.deviceId,
      lease: await this.currentLease(),
      session: this.session,
      token,
      backup: await this.backupReadiness(),
      zone: this.d.zone,
      signedInEmail: token?.email ?? "",
      nowMs: this.d.nowMs(),
      gmail: this.gmail,
      appEnv: this.d.appEnv ?? "development",
      allowlist: this.d.allowlist ?? [],
      notify: this.d.notify,
    };
  }

  /** SEND.cap.lower: lower the connected mailbox's daily limit (never above the ramp or 30). */
  async lowerCap(cap: number): Promise<{ ok: true; cap: number } | { ok: false; message: string }> {
    const mailbox = await getActiveMailbox(this.d.db);
    if (!mailbox) return { ok: false, message: "Connect Gmail first." };
    const a = new Uint8Array(8);
    globalThis.crypto.getRandomValues(a);
    const idempotencyId = `send.cap.lower:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
    const r = await lowerDailyCap(this.d.db, this.d.ctx, { mailboxId: mailbox.id, cap, idempotencyId });
    return r.ok ? { ok: true, cap: r.data?.cap ?? cap } : { ok: false, message: r.message };
  }

  /** SEND.pause.mailbox (BP-12b): pause the connected mailbox (Owner; audit "send.pause"). */
  async pauseMailbox(): Promise<{ ok: true } | { ok: false; message: string }> {
    const mailbox = await getActiveMailbox(this.d.db);
    if (!mailbox) return { ok: false, message: "Connect Gmail first." };
    const a = new Uint8Array(8);
    globalThis.crypto.getRandomValues(a);
    const idempotencyId = `send.pause.mailbox:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
    const { pauseMailboxSending } = await import("@/lib/send/controls");
    const r = await pauseMailboxSending(this.d.db, this.d.ctx, { mailboxId: mailbox.id, idempotencyId, nowMs: this.d.nowMs() });
    return r.ok ? { ok: true } : { ok: false, message: r.message };
  }

  /** Read the operator flag now (GC-I2). Never throws: a failed read is a fail-closed check. */
  async checkOperator(): Promise<OperatorCheck> {
    let check: OperatorCheck;
    try {
      check = this.d.readOperator ? await this.d.readOperator() : await readOperatorStatus({ nowMs: this.d.nowMs });
    } catch {
      check = { ok: false, reason: "unreachable", message: operatorBlockMessage(null), checkedAtMs: this.d.nowMs() };
    }
    this.operator = check;
    return check;
  }

  /** The flag turned off or could not be read: the session ends; Start sending checks again. */
  private stopForOperator(message: string): void {
    this.session = null;
    this.operatorMessage = message;
  }

  /**
   * During a session the flag is re-read on every tick (every 60 s, within OPERATOR_RECHECK_MS
   * of the last check); off or unreachable stops the session at once.
   */
  private async recheckOperator(): Promise<void> {
    if (!this.session) return;
    const check = await this.checkOperator();
    if (!operatorAllows(check, this.d.nowMs())) this.stopForOperator(operatorBlockMessage(check));
  }

  /** On open and every 60 s: watcher labels first, then replies, then stuck sends. */
  async tick(opts: { opening?: boolean } = {}): Promise<void> {
    await this.recheckOperator();
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    if (!mailbox || mailbox.pausedReason) return;
    const now = this.d.nowMs();
    if (opts.opening) await readWatcher(this.d.db, mailbox.id, this.gmail, { nowMs: now });
    await runReplyCheck(this.d.db, mailbox.id, { gmail: this.gmail, nowMs: now, notify: this.d.notify });
    await reapStaleSending(this.d.db, { currentSessionId: this.session?.id ?? null, nowMs: now });
    await reconcileSends(this.d.db, this.gmail, { nowMs: now });
  }

  /** Why Gmail cannot work at all with this Google project, or null (D279). */
  async setupProblem(): Promise<string | null> {
    return gmailSetupProblem(await this.gmail.getProfile());
  }

  /** GMAIL.connect: judge Google's answer, record the mailbox, run the first full check. */
  async connect(resp: unknown, accountEmail: string | null, expectedEmail: string | null): Promise<{ ok: true; token: GoogleToken } | { ok: false; code: string; message: string }> {
    const r = interpretGmailConsent(resp, { nowMs: this.d.nowMs(), accountEmail, expectedEmail });
    if (!r.ok) return { ok: false, code: r.code, message: r.message };
    const address = (accountEmail || r.token.email || "").toLowerCase();
    if (!address) return { ok: false, code: "no_address", message: "Google didn't share your email address. Press Sign in with Google again." };
    const c = await connectMailbox(this.d.db, this.d.ctx, { address, scopesGranted: r.token.scopes, nowMs: this.d.nowMs() });
    if (!c.ok) return { ok: false, code: c.code, message: c.message };
    return { ok: true, token: { ...r.token, email: address } };
  }

  /**
   * Google access again for setup (D277). Connecting lifts any pause, so a mailbox that is
   * connected and not waiting on Google only renews: an owner, health or kill pause stays.
   */
  async reconnect(resp: unknown, accountEmail: string | null, expectedEmail: string | null): Promise<{ ok: true; token: GoogleToken } | { ok: false; code: string; message: string }> {
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    const waitsOnGoogle = ["needs_sign_in", "admin_blocked", "scope_missing"].includes(mailbox?.pausedReason ?? "");
    return mailbox && !waitsOnGoogle ? this.renew(resp, accountEmail) : this.connect(resp, accountEmail, expectedEmail);
  }

  /**
   * Renew Google access for the connected mailbox from the founder's click (Start / Keep
   * sending, or after a reload). Only judges Google's answer: the mailbox row is unchanged.
   */
  async renew(resp: unknown, accountEmail: string | null): Promise<{ ok: true; token: GoogleToken } | { ok: false; code: string; message: string }> {
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    if (!mailbox) return { ok: false, code: "not_connected", message: "Connect Gmail first." };
    const r = interpretGmailConsent(resp, { nowMs: this.d.nowMs(), accountEmail, expectedEmail: mailbox.address });
    if (!r.ok) return { ok: false, code: r.code, message: r.message };
    // With no address the account check above had nothing to compare (D270).
    if (!(accountEmail || r.token.email)) return { ok: false, code: "no_address", message: "Google didn't share your email address. Press Sign in with Google again." };
    return { ok: true, token: { ...r.token, email: mailbox.address.toLowerCase() } };
  }

  /** The sending lock (DB-114): the device registry row that holds it, or this device takes it. */
  private async lease(): Promise<Lease> {
    const r = await this.d.db.query<{ device_id: string; name: string; last_seen: unknown }>(
      "select device_id, name, last_seen from devices where holds_send_lock order by last_seen desc limit 1",
    );
    const now = this.d.nowMs();
    if (r.rows.length && r.rows[0].device_id !== this.d.deviceId) {
      const seen = r.rows[0].last_seen as { getTime?: () => number } | string;
      const at = typeof seen === "string" ? Date.parse(seen) : (seen.getTime?.() ?? now);
      return { deviceId: r.rows[0].device_id, deviceName: r.rows[0].name, heartbeatAtMs: at };
    }
    await upsertDevice(this.d.db, { deviceId: this.d.deviceId, name: this.d.deviceName, holdsSendLock: true, nowMsIso: String(now) });
    return { deviceId: this.d.deviceId, deviceName: this.d.deviceName, heartbeatAtMs: now };
  }

  /** SEND.session.start: from the founder's click only. */
  async startSession(): Promise<{ ok: true; untilMs: number } | { ok: false; message: string }> {
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    if (!mailbox) return { ok: false, message: "Connect Gmail first." };
    const r = await startSendSession(this.d.db, this.d.ctx, {
      operator: () => this.checkOperator(),
      clicked: true,
      token: this.d.getToken(),
      lease: await this.lease(),
      deviceId: this.d.deviceId,
      nowMs: this.d.nowMs(),
      zone: this.d.zone,
      gmail: this.gmail,
      mailboxId: mailbox.id,
    });
    if (!r.ok) {
      if (r.code === "operator_off" || r.code === "operator_unreachable") this.stopForOperator(r.message);
      return { ok: false, message: r.message };
    }
    this.session = r.session;
    this.operatorMessage = null;
    await reapStaleSending(this.d.db, { currentSessionId: r.session.id, nowMs: this.d.nowMs() });
    return { ok: true, untilMs: r.session.untilMs };
  }

  /** SEND.unknown.decide. */
  async decide(sendId: string, choice: "sent" | "send_again"): Promise<{ ok: boolean; message?: string }> {
    // "Send again" goes through the send gate first (BP-12a): refused with its reason when it fails.
    const r = await decideUnknownSend(this.d.db, this.d.ctx, { sendId, choice }, await this.gateDeps());
    return r.ok ? { ok: true } : { ok: false, message: r.message };
  }

  /** WATCHER.setup "Check it works". */
  async checkWatcher(): Promise<{ running: boolean; help: string | null } | { error: string }> {
    const mailbox = await getActiveMailbox(this.d.db, "gmail");
    if (!mailbox) return { error: "Connect Gmail first." };
    const r = await confirmWatcher(this.d.db, this.d.ctx, { mailboxId: mailbox.id, gmail: this.gmail, nowMs: this.d.nowMs() });
    if (!r.ok || !r.data) return { error: r.ok ? "Try again in a minute." : r.message };
    return { running: r.data.running, help: r.data.help };
  }
}
