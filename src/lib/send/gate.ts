/**
 * The one send gate (BP-12a; GUARDRAILS_CODE "One gate", DATA_MODEL §5 can_send, D100, D450).
 *
 * The worker calls canSend(item) no more than 60 s before every Gmail call. It runs the checks in
 * GATE_ORDER (the contract list, src/lib/contracts/send-gate.ts): the operator status flag first
 * (BP-09b), then kill switch → pauses → sending device (sending lock + send session + verified
 * backup in 24 h, GC-A7) → restore hold (BP-13, DB-101) → Owner → approval (content hash) → suppression → account stopped or new
 * reply → open reply check → reply capture → legal identity and footer → email valid → region →
 * domain authentication and health → cap → send window.
 *
 * Fail closed (BR-10, CC-20): the first check that fails, answers unknown or throws wins, later
 * checks are not read, and its plain reason is stored on the step (sequence_steps.blocked_reason).
 * Pause and kill flags are read from the primary database. Every rule is read through the module
 * that owns it; nothing is re-implemented here.
 */
import type { Db } from "@/lib/db/open";
import type { GoogleToken } from "@/lib/auth/token";
import { GATE_CHECKS, type GateCheckId, type GateDecision, type SendGate } from "@/lib/contracts/send-gate";
import type { ApprovalsReader, LiveApproval } from "@/lib/contracts/approvals";
import { provider } from "@/lib/contracts/providers";
import { operatorBlockMessage, type OperatorCheck } from "@/lib/ops/operator-status";
import { canSendFrom, type Lease } from "@/lib/backup/lease";
import { backupSendBlocked, type SendReadiness } from "@/lib/backup/send-readiness";
import { sessionAllows, type SendSession } from "@/lib/send/session";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { getCaptureView, replyGate } from "@/lib/mail/capture";
import { sendReadiness, type Readiness, type ReadinessCode } from "@/lib/compliance/readiness";
import { legalIdentityStatus } from "@/lib/legal/identity";
import { domainSendGate, fromDomain } from "@/lib/health/domain";
import { mailboxCap, capDay, HARD_CAP } from "@/lib/send/caps";
import { sendStoredSequenceHash } from "@/lib/send/content-hash";

export type GateCheck = GateCheckId;
export type GateResult = GateDecision;
export type CheckOutcome = { pass: true } | { pass: false; reason?: string } | { pass: "unknown"; reason?: string };
export type GateChecks = Record<GateCheck, () => CheckOutcome | Promise<CheckOutcome>>;

/** One list in code, tested against GUARDRAILS_CODE and the prompt (CC-04). */
export const GATE_ORDER: readonly GateCheck[] = GATE_CHECKS;

/** Plain words for each check (stored as the step's blocked reason, shown to the founder). */
export const GATE_REASONS: Record<GateCheck, string> = {
  operator: "Sending is paused by the app's operator for now.",
  kill_switch: "Sending paused: the stop switch is on.",
  pauses: "Sending is paused for this workspace or mailbox.",
  sending_device: "Sending waits for a verified backup, the sending lock on this device and a started send session.",
  restore_hold: "Checking for replies since your backup. Sending resumes when done.",
  owner: "Sending waits for the Owner signed in with this email's mailbox.",
  approval: "This email changed or isn't approved. Review it again.",
  suppression: "This person asked not to be contacted.",
  account_stopped: "This account stopped or replied, so this email waits.",
  reply_check_open: 'Answer "Any replies?" for this person first.',
  reply_capture: "Replies not checked",
  legal_footer: "Your legal details or this email's subject need fixing before it can send.",
  email_valid: "This email address isn't confirmed as valid.",
  region: "This person's region needs a check before anything sends.",
  domain: "Your sending domain isn't passing its checks or is stopped.",
  cap: "Today's daily limit is reached. It sends tomorrow.",
  send_window: "Outside sending hours. It waits for the next sending window.",
};

/** Step statuses canSend accepts (approved, and the scheduler's scheduled / preflight). */
export const SENDABLE_STATUSES: readonly string[] = ["approved", "scheduled", "preflight"];
/** Account states in which no new email goes out (account stopped, DATA_MODEL §4). */
const STOPPED_ACCOUNT_STATES = new Set(["replied", "meeting", "opportunity", "won", "lost", "suppressed", "parked"]);
/** Sending hours in the deps zone: weekdays 08:00 to 18:00 (JOB-45). */
export const SEND_WINDOW = { startHour: 8, endHour: 18 } as const;

const PASS: CheckOutcome = { pass: true };
const fail = (reason?: string): CheckOutcome => (reason ? { pass: false, reason } : { pass: false });
const unknown = (reason?: string): CheckOutcome => (reason ? { pass: "unknown", reason } : { pass: "unknown" });
const ok = (cond: boolean): CheckOutcome => (cond ? PASS : fail());

/**
 * Runs the checks in GATE_ORDER. The first check that does not pass wins; an unknown answer,
 * a throw, a rejected promise or a missing reader is unknown (fail closed, CC-20).
 */
export async function runGate(checks: GateChecks): Promise<GateResult> {
  for (const check of GATE_ORDER) {
    let out: CheckOutcome | undefined;
    try {
      out = await checks[check]();
    } catch {
      return { ok: false, check, reason: GATE_REASONS[check], unknown: true };
    }
    if (out?.pass === true) continue;
    const isUnknown = out?.pass !== false;
    const reason = typeof out?.reason === "string" && out.reason.trim() ? out.reason : GATE_REASONS[check];
    return { ok: false, check, reason, unknown: isUnknown };
  }
  return { ok: true };
}

/** What canSend takes from the running app (not from the database). */
export interface GateDeps {
  /** The latest operator status check (the session re-reads it at least every 60 s). */
  operator: OperatorCheck | null;
  deviceId: string;
  lease: Lease | null;
  session: SendSession | null;
  token: GoogleToken | null;
  backup: SendReadiness;
  /** IANA zone the send window is read in. */
  zone: string;
  signedInEmail: string;
  nowMs: number;
  /** Optional reader override; default is provider("approvals-read") (fail closed until BP-09). */
  approvals?: ApprovalsReader;
}

interface StepContext {
  ws: string;
  stepId: string;
  status: string;
  channel: string;
  sequenceId: string;
  version: number;
  personId: string | null;
  accountId: string;
  accountStatus: string | null;
  accountDomain: string | null;
  email: string | null;
  emailStatus: string | null;
  wsPausedAt: string | null;
  wsPausedReason: string | null;
  mailboxId: string | null;
  mailboxAddress: string | null;
  fromAddress: string | null;
  mailboxPausedReason: string | null;
  mailboxZone: string | null;
}

async function loadStep(db: Db, stepId: string, expectedWs?: string): Promise<StepContext> {
  const r = await db.query<{
    ws: string;
    status: string;
    channel: string;
    sequence_id: string;
    version: number;
    person_id: string | null;
    account_id: string;
    account_status: string | null;
    account_domain: string | null;
    email: string | null;
    email_status: string | null;
    ws_paused_at: string | null;
    ws_paused_reason: string | null;
    mailbox_id: string | null;
    address: string | null;
    from_address: string | null;
    mb_paused_reason: string | null;
    mb_zone: string | null;
  }>(
    `select st.workspace_id as ws, st.status, st.channel, st.sequence_id, s.version, st.person_id,
            s.account_id, a.status as account_status, a.domain_norm as account_domain,
            p.email, p.email_status,
            w.paused_at::text as ws_paused_at, w.paused_reason as ws_paused_reason,
            s.mailbox_id, m.address, m.from_address, m.paused_reason as mb_paused_reason, m.time_zone as mb_zone
       from sequence_steps st
       join sequences s on s.id = st.sequence_id
       join workspaces w on w.id = st.workspace_id
       left join accounts a on a.id = s.account_id
       left join people p on p.id = st.person_id
       left join mailboxes m on m.id = s.mailbox_id
      where st.id = $1`,
    [stepId],
  );
  const x = r.rows[0];
  if (!x) throw new Error("step not found");
  if (expectedWs !== undefined && x.ws !== expectedWs) throw new Error("step is in another workspace");
  return {
    ws: x.ws,
    stepId,
    status: x.status,
    channel: x.channel,
    sequenceId: x.sequence_id,
    version: Number(x.version),
    personId: x.person_id,
    accountId: x.account_id,
    accountStatus: x.account_status,
    accountDomain: x.account_domain,
    email: x.email,
    emailStatus: x.email_status,
    wsPausedAt: x.ws_paused_at,
    wsPausedReason: x.ws_paused_reason,
    mailboxId: x.mailbox_id,
    mailboxAddress: x.address,
    fromAddress: x.from_address,
    mailboxPausedReason: x.mb_paused_reason,
    mailboxZone: x.mb_zone,
  };
}

function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= fn());
}

const LEGAL_CODES: ReadonlySet<ReadinessCode> = new Set<ReadinessCode>(["legal_identity", "first_touch_prefix", "step_missing"]);
const REGION_CODES: ReadonlySet<ReadinessCode> = new Set<ReadinessCode>([
  "region_unknown",
  "region_ca_no_proof",
  "region_uk_sole_trader",
  "step_missing",
]);
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_EMAIL_STATES = new Set(["valid", "founder_confirmed"]);

/** Weekday and hour of an instant in a zone (throws on an unknown zone: unknown, fail closed). */
function localWeekdayHour(ms: number, zone: string): { weekday: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  if (!weekday || !Number.isFinite(hour)) throw new Error("unreadable time");
  return { weekday, hour };
}

export function inSendWindow(nowMs: number, zone: string): boolean {
  const { weekday, hour } = localWeekdayHour(nowMs, zone);
  if (weekday === "Sat" || weekday === "Sun") return false;
  return hour >= SEND_WINDOW.startHour && hour < SEND_WINDOW.endHour;
}

/** The sending domain counters and rolling 24 h use: the lower-case From domain (D451). */
function sendingAddress(c: StepContext): string | null {
  return c.fromAddress ?? c.mailboxAddress;
}

/** Read-only room left today on the mailbox and its domain (reservation itself is caps.ts). */
async function hasCapRoom(db: Db, c: StepContext, nowMs: number): Promise<boolean> {
  if (!c.mailboxId) return false;
  const domain = fromDomain(sendingAddress(c) ?? "");
  if (!domain) return false;
  const mbCap = await mailboxCap(db, c.mailboxId);
  const dom = await db.query<{ cap: number }>("select daily_cap as cap from sending_domains where lower(domain) = $1", [domain]);
  const domCap = Math.min(dom.rows.length ? Number(dom.rows[0].cap) : HARD_CAP, HARD_CAP);
  const day = capDay(nowMs, c.mailboxZone);
  const counts = await db.query<{ scope: string; n: number }>(
    `select scope, count as n from send_counters
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))`,
    [c.mailboxId, domain, day],
  );
  const count = (s: string) => Number(counts.rows.find((r) => r.scope === s)?.n ?? 0);
  if (count("mailbox") >= mbCap || count("domain") >= domCap) return false;
  // Gmail's own window is a rolling 24 h (EM-04).
  const rolling = await db.query<{ n: number }>(
    "select count(*)::int as n from sends where mailbox_id = $1 and sent_at > to_timestamp($2::double precision / 1000)",
    [c.mailboxId, nowMs - 24 * 60 * 60_000],
  );
  return Number(rolling.rows[0].n) < mbCap;
}

/** Builds the 17 readers for one step. Each reads only what it needs, once. */
export function gateChecks(db: Db, stepId: string, deps: GateDeps, expectedWs?: string): GateChecks {
  const ctx = once(() => loadStep(db, stepId, expectedWs));
  const readiness = once(async (): Promise<Readiness> => sendReadiness(db, { ws: (await ctx()).ws, stepId }));
  const isEmail = async () => (await ctx()).channel === "email";
  let approval: LiveApproval | null = null;

  return {
    operator: () => {
      const op = deps.operator;
      if (!op) return unknown(operatorBlockMessage(op));
      if (op.ok) return op.status.sending === "on" ? PASS : fail(operatorBlockMessage(null));
      return op.reason === "off" ? fail(operatorBlockMessage(op)) : unknown(operatorBlockMessage(op));
    },

    kill_switch: async () => {
      const c = await ctx();
      return ok(c.wsPausedReason !== "kill" && c.mailboxPausedReason !== "kill");
    },

    pauses: async () => {
      const c = await ctx();
      return ok(c.wsPausedAt === null && c.wsPausedReason === null && c.mailboxPausedReason === null);
    },

    sending_device: () => {
      const { lease, session, token, deviceId, nowMs, zone, backup } = deps;
      if (!canSendFrom(lease, deviceId, nowMs)) return fail();
      if (!session || session.deviceId !== deviceId) return fail();
      if (!sessionAllows(session, token, { nowMs, zone }).ok) return fail();
      if (backupSendBlocked(backup, nowMs).blocked) return fail();
      return PASS;
    },

    restore_hold: async () => {
      // BP-13 (DB-101): set by every restore, cleared only when the Gmail search since the
      // backup's time and the Drive suppression merge have both finished. Read directly from
      // settings_local (src/lib/suppression/restore-hold.ts writes it; no import, no cycle).
      const r = await db.query<{ n: number }>("select count(*)::int as n from settings_local where name = 'restore_hold'");
      return ok(Number(r.rows[0]?.n ?? 0) === 0);
    },

    owner: async () => {
      // v1 has one founder per workspace (D118): the Owner seat is active and never away; the
      // check is that the signed-in founder is the mailbox this sequence is pinned to (GC-B4).
      // The Owner is the founder as sign-in recorded them (settings_local founder_email), or,
      // before that is recorded, the founder whose Gmail mailboxes this workspace connected.
      const c = await ctx();
      if (!c.mailboxId || !c.mailboxAddress) return fail();
      const me = deps.signedInEmail?.trim().toLowerCase();
      if (!me) return fail();
      const owner = await db.query<{ a: string }>(
        `select lower(value #>> '{}') as a from settings_local where name = 'founder_email' and jsonb_typeof(value) = 'string'`,
      );
      if (owner.rows.length) return ok(owner.rows.some((r) => r.a === me));
      const boxes = await db.query<{ a: string }>("select lower(address) as a from mailboxes where workspace_id = $1", [c.ws]);
      return ok(boxes.rows.some((r) => r.a === me));
    },

    approval: async () => {
      const c = await ctx();
      // A cancelled step is held by the check that names its cause (suppression, reply or
      // account stop); account_stopped holds it in any case. Any other status that is not
      // sendable (draft, ready after Undo, sent, in flight) is held here.
      if (!SENDABLE_STATUSES.includes(c.status) && c.status !== "cancelled") return fail();
      const reader = deps.approvals ?? provider("approvals-read");
      const subject = { type: "sequence" as const, id: c.sequenceId };
      const live = await reader.live(c.ws, subject);
      if (!live) return fail();
      if (Number(live.subjectVersion) !== c.version) return fail();
      const hash = await sendStoredSequenceHash(db, c.sequenceId);
      if (!hash) return unknown();
      if (!(await reader.coversCurrentContent(c.ws, subject, hash))) return fail();
      approval = live;
      return PASS;
    },

    suppression: async () => {
      const c = await ctx();
      const email = c.email?.trim() ? c.email : undefined;
      const domain = !email && c.accountDomain?.trim() ? c.accountDomain : undefined;
      if (!email && !domain) return unknown();
      return ok(!(await createSuppressionChecker(db).isSuppressed(c.ws, email ? { email } : { domain })));
    },

    account_stopped: async () => {
      const c = await ctx();
      if (c.status === "cancelled") return fail();
      if (c.accountStatus === null || STOPPED_ACCOUNT_STATES.has(c.accountStatus)) return fail();
      // A human reply from this account or person since the approval stops it (no approval
      // time known = any reply counts).
      const since = approval ? Date.parse(approval.approvedAt) : Number.NaN;
      const r = await db.query<{ n: number }>(
        `select count(*)::int as n from replies
          where workspace_id = $1 and not is_auto_reply
            and (account_id = $2 or person_id = $3 or ($4::text is not null and lower(from_address) = lower($4::text)))
            and ($5::double precision is null or received_at > to_timestamp($5::double precision / 1000))`,
        [c.ws, c.accountId, c.personId, c.email, Number.isFinite(since) ? since : null],
      );
      return ok(Number(r.rows[0].n) === 0);
    },

    reply_check_open: async () => {
      // The manual path's "Any replies?" question (reply_checks kind manual) still unanswered.
      const c = await ctx();
      const r = await db.query<{ n: number }>(
        `select count(*)::int as n from reply_checks rc join sends s on s.id = rc.send_id
          where rc.workspace_id = $1 and rc.kind = 'manual' and rc.answered_at is null
            and (s.account_id = $2 or s.person_id = $3)`,
        [c.ws, c.accountId, c.personId],
      );
      return ok(Number(r.rows[0].n) === 0);
    },

    reply_capture: async () => {
      const c = await ctx();
      if (!c.mailboxId) return unknown();
      return ok(replyGate(await getCaptureView(db, c.mailboxId, { nowMs: deps.nowMs })).ok);
    },

    legal_footer: async () => {
      const c = await ctx();
      if (!(await legalIdentityStatus(db, c.ws)).complete) return fail();
      return ok(!(await readiness()).blocks.some((b) => LEGAL_CODES.has(b.code)));
    },

    email_valid: async () => {
      if (!(await isEmail())) return PASS;
      const c = await ctx();
      return ok(!!c.email && EMAIL_SHAPE.test(c.email) && VALID_EMAIL_STATES.has(c.emailStatus ?? ""));
    },

    region: async () => ok(!(await readiness()).blocks.some((b) => REGION_CODES.has(b.code))),

    domain: async () => {
      if (!(await isEmail())) return PASS;
      const c = await ctx();
      const from = sendingAddress(c);
      if (!from) return fail();
      const domain = fromDomain(from);
      if (domain) {
        const flags = await db.query<{ paused: boolean; halted: boolean }>(
          "select paused_at is not null as paused, halted_at is not null as halted from sending_domains where lower(domain) = $1",
          [domain],
        );
        if (flags.rows.some((f) => f.paused || f.halted)) return fail();
      }
      return ok(
        (
          await domainSendGate(db, {
            ws: c.ws,
            fromAddress: from,
            mode: "gmail",
          })
        ).ok,
      );
    },

    cap: async () => {
      // LinkedIn never takes an email slot (GC-B2).
      if (!(await isEmail())) return PASS;
      return ok(await hasCapRoom(db, await ctx(), deps.nowMs));
    },

    send_window: () => ok(inSendWindow(deps.nowMs, deps.zone)),
  };
}

/** Stores the gate's answer on the step: the plain reason, or null when it passes. */
async function recordBlockedReason(db: Db, stepId: string, reason: string | null): Promise<void> {
  const cur = await db.query<{ r: string | null }>("select blocked_reason as r from sequence_steps where id = $1", [stepId]);
  if (cur.rows.length === 0 || cur.rows[0].r === reason) return;
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  const id = `send.gate.reason:${stepId}:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  await db.writeOnce(id, (tx) => tx.query("update sequence_steps set blocked_reason = $2 where id = $1", [stepId, reason]));
}

/** canSend(item): every check in order for one sequence step; the reason is stored on the step. */
export async function canSend(db: Db, item: { stepId: string }, deps: GateDeps, expectedWs?: string): Promise<GateResult> {
  const result = await runGate(gateChecks(db, item.stepId, deps, expectedWs));
  try {
    await recordBlockedReason(db, item.stepId, result.ok ? null : result.reason);
  } catch (e) {
    // Recording the reason is bookkeeping: a failed write never turns a block into a pass, and
    // a pass whose write failed throws, so the caller sends nothing (fail closed).
    if (result.ok) throw e;
  }
  return result;
}

export type SendBlockerKey = "gmail" | "backup" | "legal_identity" | "sending_lock";
export interface SendBlocker {
  key: SendBlockerKey;
  label: string;
}

export const SEND_BLOCKER_LABELS: Record<SendBlockerKey, string> = {
  gmail: "Connect Gmail",
  backup: "Sending waits for a verified backup",
  legal_identity: "Add your legal details (company name, postal address and privacy link)",
  sending_lock: "Move sending to this device",
};

/** "Nothing can send yet": each missing precondition by name (GC-A7, DB-113, DB-114). */
export async function sendBlockers(
  db: Db,
  a: {
    ws: string;
    deviceId: string;
    lease: Lease | null;
    backup: SendReadiness;
    nowMs: number;
  },
): Promise<SendBlocker[]> {
  const out: SendBlocker[] = [];
  const add = (key: SendBlockerKey) => out.push({ key, label: SEND_BLOCKER_LABELS[key] });
  let gmailOk = false;
  try {
    const m = await db.query<{ n: number }>(
      `select count(*)::int as n from mailboxes
        where workspace_id = $1 and (paused_reason is null or paused_reason not in ('needs_sign_in','admin_blocked','scope_missing'))`,
      [a.ws],
    );
    gmailOk = Number(m.rows[0].n) > 0;
  } catch {
    gmailOk = false;
  }
  if (!gmailOk) add("gmail");
  if (backupSendBlocked(a.backup, a.nowMs).blocked) add("backup");
  let legalOk = false;
  try {
    legalOk = (await legalIdentityStatus(db, a.ws)).complete;
  } catch {
    legalOk = false;
  }
  if (!legalOk) add("legal_identity");
  if (!canSendFrom(a.lease, a.deviceId, a.nowMs)) add("sending_lock");
  return out;
}

// ---------------------------------------------------------------------------------------------
// Contract CT-W/send-gate (D203): the provider other prompts read (src/lib/contracts/send-gate.ts).

/** Emails one mailbox may still send today: min(mailbox room, its domain's room), never below 0. */
export async function mailboxCapLeft(db: Db, mailboxId: string, nowMs: number): Promise<{ left: number; domain: string | null; domainLeft: number }> {
  const m = await db.query<{
    address: string;
    from_address: string | null;
    time_zone: string | null;
  }>("select address, from_address, time_zone from mailboxes where id = $1", [mailboxId]);
  const row = m.rows[0];
  const domain = row ? fromDomain(row.from_address ?? row.address) : null;
  if (!row || !domain) return { left: 0, domain: null, domainLeft: 0 };
  const day = capDay(nowMs, row.time_zone);
  const dom = await db.query<{ cap: number }>("select daily_cap as cap from sending_domains where lower(domain) = $1", [domain]);
  const domCap = Math.min(dom.rows.length ? Number(dom.rows[0].cap) : HARD_CAP, HARD_CAP);
  const counts = await db.query<{ scope: string; n: number }>(
    `select scope, count as n from send_counters
      where day = $3::date and ((scope = 'mailbox' and scope_id = $1) or (scope = 'domain' and scope_id = $2))`,
    [mailboxId, domain, day],
  );
  const count = (s: string) => Number(counts.rows.find((r) => r.scope === s)?.n ?? 0);
  const domainLeft = Math.max(0, domCap - count("domain"));
  const left = Math.max(0, Math.min((await mailboxCap(db, mailboxId)) - count("mailbox"), domainLeft));
  return { left, domain, domainLeft };
}

/** Today's room on one mailbox, or on all the workspace's mailboxes (each domain counted once). */
export async function capLeftToday(db: Db, ws: string, nowMs: number, mailboxId?: string): Promise<number> {
  const ids = mailboxId
    ? (await db.query<{ id: string }>("select id from mailboxes where id = $1 and workspace_id = $2", [mailboxId, ws])).rows.map((r) => r.id)
    : (await db.query<{ id: string }>("select id from mailboxes where workspace_id = $1", [ws])).rows.map((r) => r.id);
  const byDomain = new Map<string, { sum: number; domainLeft: number }>();
  for (const id of ids) {
    const r = await mailboxCapLeft(db, id, nowMs);
    if (!r.domain) continue;
    const d = byDomain.get(r.domain) ?? { sum: 0, domainLeft: r.domainLeft };
    d.sum += r.left;
    byDomain.set(r.domain, d);
  }
  let total = 0;
  for (const d of byDomain.values()) total += Math.min(d.sum, d.domainLeft);
  return Math.max(0, total);
}

/** A not-ready gate: holds everything (fail closed) and has no room. */
export const SEND_GATE_NOT_READY: GateResult = {
  ok: false,
  check: "operator",
  reason: "Sending isn't set up yet",
  unknown: true,
};

export interface SendGateSource {
  /** The gate's readers for one step in this workspace; null = not ready (holds the item). */
  checksFor(ws: string, stepId: string): Promise<GateChecks | null>;
  /** Raw room left today; null = not ready (0). */
  capLeft(ws: string, mailboxId?: string): Promise<number | null>;
  /** Called with the decision (the real source stores the blocked reason). */
  record?(stepId: string, d: GateResult): Promise<void>;
}

/** The SendGate contract over a source. Any throw or missing source holds / answers 0. */
export function createSendGate(src: SendGateSource): SendGate {
  return {
    async canSend(ws, item) {
      let checks: GateChecks | null;
      try {
        checks = await src.checksFor(ws, item.stepId);
      } catch {
        checks = null;
      }
      if (!checks) return SEND_GATE_NOT_READY;
      const d = await runGate(checks);
      if (src.record) {
        try {
          await src.record(item.stepId, d);
        } catch (e) {
          if (d.ok) throw e;
        }
      }
      return d;
    },
    async capLeftToday(ws, mailboxId) {
      try {
        const n = await src.capLeft(ws, mailboxId);
        return n === null || !Number.isFinite(n) ? 0 : Math.max(0, Math.floor(n));
      } catch {
        return 0;
      }
    },
  };
}

/** The real provider: the app's database and this tab's gate deps (both read at call time). */
export function createSendGateProvider(o: { db: () => Db | null; deps: () => Promise<GateDeps | null> | GateDeps | null }): SendGate {
  return createSendGate({
    async checksFor(ws, stepId) {
      const db = o.db();
      const deps = await o.deps();
      return db && deps ? gateChecks(db, stepId, deps, ws) : null;
    },
    async capLeft(ws, mailboxId) {
      const db = o.db();
      const deps = await o.deps();
      return db && deps ? capLeftToday(db, ws, deps.nowMs, mailboxId) : null;
    },
    async record(stepId, d) {
      const db = o.db();
      if (db) await recordBlockedReason(db, stepId, d.ok ? null : d.reason);
    },
  });
}
