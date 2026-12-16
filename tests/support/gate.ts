// BP-12a tests-first helpers (tests-ahead draft, D451): a world in which ONE approved email step
// would pass every canSend check, so each test can break exactly one thing. Built on BP-03e's
// mail rig (connected Gmail, stateful fake, controllable clock) and the shared outreach seed.
//
// The passing world: operator flag on (BP-09b), no pause or kill flag, this device holds the
// sending lock with an open send session and a backup verified 1 h ago, the signed-in founder is
// the Owner, the sequence approved by BP-09, nobody suppressed, no reply, reply capture healthy
// (a check just ran), legal identity complete, email valid, region US, the sending domain passes
// (sending_domains row), counters empty, step due now (Monday 09:00 in Los Angeles).
import { mailRig, ZONE, ALLOWLIST, FOUNDER, type MailRig } from "./mail";
import { seedOutreach, seedLegalIdentity, type Outreach, type OutreachSeed, T0, HOUR, MIN } from "./outreach";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { createApprovalsReader } from "../../src/lib/approval/read";
import type { SendSession } from "../../src/lib/send/session";
import type { Lease } from "../../src/lib/backup/lease";
import type { OperatorCheck } from "../../src/lib/ops/operator-status";
import type { SendReadiness } from "../../src/lib/backup/send-readiness";

export { T0, HOUR, MIN, ZONE, FOUNDER, ALLOWLIST };
export const DEVICE = "laptop";
export const OTHER_DEVICE = "desktop";
export const FOUNDER_DOMAIN = "example.com";

export function lease(holder = DEVICE, at = T0): Lease {
  return { deviceId: holder, deviceName: holder, heartbeatAtMs: at };
}

export function session(nowMs = T0, deviceId = DEVICE): SendSession {
  return { id: `ss_test_${deviceId}`, deviceId, startedAtMs: nowMs, untilMs: nowMs + 50 * MIN, dayKey: "2026-12-07" };
}

export const OPERATOR_ON = (at = T0): OperatorCheck => ({ ok: true, status: { sending: "on", message: "" }, checkedAtMs: at }) as OperatorCheck;
export const OPERATOR_OFF = (at = T0): OperatorCheck =>
  ({ ok: false, reason: "off", message: "Sending is paused for maintenance until 3 pm PT.", checkedAtMs: at }) as OperatorCheck;

export const BACKUP_OK: SendReadiness = { lastVerifiedAtMs: T0 - HOUR, pendingUpload: false };

/** The dependencies canSend and sendStep take from the running app (not from the database). */
export interface GateDepsFixture {
  operator: OperatorCheck | null;
  deviceId: string;
  lease: Lease | null;
  session: SendSession | null;
  token: MailRig["token"] | null;
  backup: SendReadiness;
  zone: string;
  signedInEmail: string;
  nowMs: number;
}

/** Plus what the BP-03e worker takes (Gmail adapter, site environment, test recipients). */
export type GateDeps = GateDepsFixture & {
  gmail: MailRig["gmail"];
  appEnv: "development" | "staging" | "production";
  allowlist: string[];
};

export interface GateWorld {
  rig: MailRig;
  o: Outreach;
  deps: (over?: Partial<GateDeps>) => GateDeps;
}

/** A sending domain row that passes every check (BP-11 table; BP-12a adds pause/halt/cap). */
export async function seedPassingDomain(rig: MailRig, domain = FOUNDER_DOMAIN): Promise<void> {
  await rig.db.raw.query(
    `insert into sending_domains (domain, spf, dkim, dmarc, spf_reason, dkim_reason, dmarc_reason, dkim_selector, signing_confirmed_at, checked_at)
     values ($1, 'pass', 'pass', 'pass', 'ok', 'ok', 'ok', 'google', to_timestamp($2::double precision / 1000), to_timestamp($2::double precision / 1000))
     on conflict do nothing`,
    [domain, T0 - HOUR],
  );
}

export async function gateWorld(o: OutreachSeed = {}): Promise<GateWorld> {
  const rig = await mailRig();
  await rig.db.raw.query("update mailboxes set time_zone = $2 where id = $1", [rig.mailboxId, ZONE]);
  await seedLegalIdentity(rig.db, rig.ws);
  await seedPassingDomain(rig);
  await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
  const out = await seedOutreach(rig.db, { approve: true, mailboxId: rig.mailboxId, ...o });
  const deps: GateWorld["deps"] = (over = {}) => ({
    operator: OPERATOR_ON(rig.clock.now),
    deviceId: DEVICE,
    lease: lease(DEVICE, rig.clock.now),
    session: session(T0),
    token: rig.token,
    backup: BACKUP_OK,
    zone: ZONE,
    signedInEmail: FOUNDER,
    nowMs: rig.clock.now,
    gmail: rig.gmail,
    appEnv: "development" as const,
    allowlist: ALLOWLIST,
    // BP-09 is merged: the gate reads the real approvals table (D464), so voiding an approval
    // in the database is seen exactly as the app sees it.
    approvals: createApprovalsReader(rig.db.raw),
    ...over,
  });
  return { rig, o: out, deps };
}

/** Put the founder's mailbox on day N of its ramp with the cap the ramp allows (fixture). */
export async function setRamp(rig: MailRig, cleanDays: number, mailboxId = rig.mailboxId): Promise<void> {
  const cap = Math.min(30, 10 + 5 * Math.floor(cleanDays / 3));
  await rig.db.raw.query("update mailboxes set clean_days = $2, daily_cap = $3 where id = $1", [mailboxId, cleanDays, cap]);
}

/** Set a counter directly (a fixture for "already N sent today"). */
export async function setCount(rig: MailRig, scope: "mailbox" | "domain", scopeId: string, day: string, n: number): Promise<void> {
  await rig.db.raw.query(
    `insert into send_counters (scope, scope_id, day, count) values ($1, $2, $3::date, $4)
     on conflict (scope, scope_id, day) do update set count = excluded.count`,
    [scope, scopeId, day, n],
  );
}

export async function getCount(rig: MailRig, scope: "mailbox" | "domain", scopeId: string, day: string): Promise<number> {
  const r = await rig.db.query<{ n: number }>("select count as n from send_counters where scope = $1 and scope_id = $2 and day = $3::date", [scope, scopeId, day]);
  return r.rows.length ? Number(r.rows[0].n) : 0;
}

/** Add a second mailbox on a domain (another Gmail login on the same company domain). */
export async function addMailbox(rig: MailRig, address: string, o: { cleanDays?: number; dailyCap?: number } = {}): Promise<string> {
  const r = await rig.db.raw.query<{ id: string }>(
    `insert into mailboxes (workspace_id, address, scopes_granted, capture_status, daily_cap, clean_days, time_zone, last_check_ok_at, first_full_check_at)
     values ($1, $2, $3, 'healthy', $4, $5, $6, to_timestamp($7::double precision / 1000), to_timestamp($7::double precision / 1000)) returning id`,
    [rig.ws, address, rig.token.scopes, o.dailyCap ?? Math.min(30, 10 + 5 * Math.floor((o.cleanDays ?? 0) / 3)), o.cleanDays ?? 0, ZONE, rig.clock.now],
  );
  return r.rows[0].id;
}

export const TODAY = "2026-12-07";
export const TOMORROW = "2026-12-08";
