// BP-13 test support (tests-ahead draft): seeds for the opt-out, suppression, bounce and health
// tests. Tables come from earlier prompts (accounts/people BP-05a, sequences/sequence_steps
// BP-07, mailboxes/sends/reply_checks/replies BP-03e, sending_domains BP-11, health_events and
// the pause columns BP-12a); BP-13 adds only the bounce columns and settings_local.restore_hold
// (D470). Column names follow docs/spec/DATA_MODEL.md; the builder may adapt a seed to the real
// columns (a helper may change, an assertion may not, D145).
import type { Db } from "./db";
import { seedOutreach } from "./outreach";
import { FakeGmail } from "../../src/fakes/gmail";
import { GmailAdapter } from "../../src/lib/mail/gmail";
import { connectMailbox } from "../../src/lib/mail/mailbox";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { SCOPE } from "../../src/lib/auth/scopes";
import { canSend as gateCanSend } from "../../src/lib/send/can-send";
import { withCode, type CodedGateResult } from "../../src/lib/send/can-send";
import { lease, session, OPERATOR_ON, DEVICE } from "./gate";

export const T0 = Date.parse("2026-12-07T10:00:00Z");
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** SQL for a millisecond instant passed as a parameter (no `new Date()` in tests, CC-25). */
export const TS = (n: number) => `to_timestamp($${n}::double precision / 1000)`;

export const FOUNDER = "avery@lane-labs.example";
export const LEGAL = {
  legal_entity: "Example Labs Inc.",
  postal_address: "100 Example Street, Springfield, EX 00000",
  privacy_url: "https://example.com/privacy",
  retention_months: 12,
};
export const SENDER = { name: "Avery Founder", company: "Example Labs Inc.", email: FOUNDER };

/** A complete GC-F1 footer (identity, address, privacy, opt-out line, mailto) for seeded bodies;
 * the builder swaps in BP-07/BP-11's rendered footer if the checker wants its exact form. */
export const FOOTER_TEXT = [
  `${SENDER.name}, ${LEGAL.legal_entity}`,
  LEGAL.postal_address,
  `Privacy: ${LEGAL.privacy_url}`,
  `Reply STOP or click unsubscribe: mailto:${FOUNDER}?subject=unsubscribe`,
].join("\n");

export const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return (await db.query(sql, params)).rows.length;
}

export interface Seeded {
  ws: string;
  accountId: string;
  personId: string;
  email: string;
}

/**
 * One account with one person (email_status valid). The account is written mid-sequence
 * ('in_sequence') the way BP-09/BP-12b would leave it: the transition guard only lets a new
 * account start in 'universe', so the account row alone is written with triggers off (as
 * outreach.ts seedOutreach does, D442); the person is inserted with triggers on (normalised).
 */
export async function seedPerson(
  db: Db,
  opts: { email?: string; name?: string; accountId?: string; domain?: string } = {},
): Promise<Seeded> {
  const ws = await wsOf(db);
  // The signed-in founder (FOUNDER), as sign-in records it on this device (settings_local
  // founder_email, as outreach.ts ownerCtx does): the footer's mailto and the Owner check use it.
  await db.raw.query("insert into settings_local (name, value) values ('founder_email', $1::jsonb) on conflict (name) do nothing", [JSON.stringify(FOUNDER)]);
  const email = opts.email ?? "dana@brightwell.example.com";
  const domain = opts.domain ?? email.split("@")[1];
  let accountId = opts.accountId;
  if (!accountId) {
    accountId = globalThis.crypto.randomUUID();
    await db.raw.query("set session_replication_role = replica");
    try {
      await db.raw.query("insert into accounts (id, workspace_id, name, domain_norm, status) values ($1, $2, $3, $4, 'in_sequence')", [
        accountId,
        ws,
        domain.split(".")[0],
        domain,
      ]);
    } finally {
      await db.raw.query("set session_replication_role = origin");
    }
  }
  const personId = (
    await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status, region) values ($1, $2, $3, 'Head of Support', $4, 'valid', 'us') returning id",
      [ws, accountId, opts.name ?? "Dana Reyes", email],
    )
  ).rows[0].id;
  return { ws, accountId, personId, email: email.trim().toLowerCase() };
}

let keySeq = 0;
/** One step per status for the person, on the account's live sequence (created if missing). */
export async function seedSteps(db: Db, p: Seeded, statuses: string[], channel = "email"): Promise<string[]> {
  const existing = await db.query<{ id: string }>(
    "select id from sequences where account_id = $1 and status not in ('ended','superseded','cancelled') limit 1",
    [p.accountId],
  );
  const seqId =
    existing.rows[0]?.id ??
    (
      await db.query<{ id: string }>(
        "insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'approved') returning id",
        [p.ws, p.accountId],
      )
    ).rows[0].id;
  const next = await db.query<{ n: number }>("select coalesce(max(step_no), 0)::int as n from sequence_steps where sequence_id = $1", [seqId]);
  const base = Number(next.rows[0].n);
  const ids: string[] = [];
  for (const [i, status] of statuses.entries()) {
    const r = await db.query<{ id: string }>(
      "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id",
      [p.ws, seqId, p.personId, base + i + 1, (base + i) * 3, channel, status, `bp13-k-${++keySeq}-${globalThis.crypto.randomUUID()}`],
    );
    ids.push(r.rows[0].id);
  }
  return ids;
}

export async function stepStatuses(db: Db, personId: string): Promise<string[]> {
  return (await db.query<{ status: string }>("select status from sequence_steps where person_id = $1 order by step_no", [personId])).rows.map((r) => r.status);
}

/** The ramp's cap for N clean days (GC-B1; the mailboxes_cap_within_ramp trigger). */
const rampCap = (cleanDays: number) => Math.min(30, 10 + 5 * Math.floor(cleanDays / 3));

/** A mailbox (BP-03e) on a sending domain (BP-11), ramp past its start. */
export async function seedMailbox(db: Db, opts: { address?: string; cleanDays?: number; dailyCap?: number } = {}): Promise<{ mailboxId: string; domainId: string }> {
  const ws = await wsOf(db);
  const address = (opts.address ?? FOUNDER).toLowerCase();
  const domain = address.split("@")[1];
  await db.query("insert into sending_domains (domain) values ($1) on conflict do nothing", [domain]);
  const domainId = (await db.query<{ id: string }>("select id from sending_domains where lower(domain) = $1", [domain])).rows[0].id;
  const cleanDays = opts.cleanDays ?? 9;
  const mailboxId = (
    await db.query<{ id: string }>(
      "insert into mailboxes (workspace_id, address, from_address, daily_cap, clean_days) values ($1, $2, $2, $3, $4) returning id",
      [ws, address, opts.dailyCap ?? rampCap(cleanDays), cleanDays],
    )
  ).rows[0].id;
  return { mailboxId, domainId };
}

let sendSeq = 0;
/** `n` sent emails from the mailbox at `atMs` (each its own Message-ID and recipient). */
export async function seedSends(db: Db, mailboxId: string, n: number, atMs: number, opts: { to?: string; personId?: string | null } = {}): Promise<Array<{ id: string; messageId: string }>> {
  const mb = await db.query<{ ws: string; domain_id: string | null }>(
    "select m.workspace_id as ws, d.id as domain_id from mailboxes m left join sending_domains d on lower(d.domain) = split_part(lower(coalesce(m.from_address, m.address)), '@', 2) where m.id = $1",
    [mailboxId],
  );
  const { ws, domain_id: domainId } = mb.rows[0];
  const accountId = opts.personId
    ? (await db.query<{ a: string }>("select account_id as a from people where id = $1", [opts.personId])).rows[0]?.a ?? null
    : null;
  const out: Array<{ id: string; messageId: string }> = [];
  for (let i = 0; i < n; i++) {
    const k = ++sendSeq;
    const messageId = `<bp13-${k}-${globalThis.crypto.randomUUID()}@lane-labs.example>`;
    const r = await db.query<{ id: string }>(
      `insert into sends (workspace_id, mailbox_id, domain_id, kind, status, send_key, message_id, recipient, person_id, account_id, attempted_at, sent_at, proof_source)
       values ($1, $2, $3, 'first_touch', 'sent', $4, $5, $6, $7, $8, ${TS(9)}, ${TS(9)}, 'sent_folder') returning id`,
      [ws, mailboxId, domainId, `bp13-send-${k}-${messageId}`, messageId, opts.to ?? `p${k}@prospect${k}.example`, opts.personId ?? null, accountId, atMs],
    );
    out.push({ id: r.rows[0].id, messageId });
  }
  return out;
}

/** The Gmail adapter and token of the last seedReadyToSend world (the running app's side). */
let ready: { gmail: GmailAdapter; token: { accessToken: string; scopes: string[]; email: string; expiresAtMs: number } } | null = null;

/**
 * D472: BP-13's tests were drafted against canSend(db, { stepId, nowMs }) -> { ok, code, reason }.
 * BP-12a's real gate takes the running app's deps and answers { ok, check, reason }; this helper
 * passes the deps of the seedReadyToSend world (device lease, session, verified backup, operator
 * on, the founder signed in, zone UTC so T0 is inside the window) and maps the check to its code
 * with withCode() from src/lib/send/can-send. The assertions are unchanged.
 */
export async function canSend(db: Db, i: { stepId: string; nowMs: number }): Promise<CodedGateResult> {
  if (!ready) throw new Error("canSend (test): call seedReadyToSend first");
  const r = await gateCanSend(db as never, { stepId: i.stepId }, {
    operator: OPERATOR_ON(i.nowMs),
    deviceId: DEVICE,
    lease: lease(DEVICE, i.nowMs),
    session: session(i.nowMs),
    token: { ...ready.token, expiresAtMs: i.nowMs + HOUR }, // sign-in is not what these tests check: valid at nowMs
    backup: { lastVerifiedAtMs: i.nowMs - HOUR, pendingUpload: false },
    zone: "UTC",
    signedInEmail: FOUNDER,
    nowMs: i.nowMs,
    gmail: ready.gmail,
    appEnv: "development" as const,
    allowlist: [FOUNDER],
  } as never);
  return withCode(r);
}

/** The Gate deps a seedReadyToSend step passes with (the running app's side of canSend). */
export const READY_ZONE = "America/Los_Angeles";

/**
 * A step that passes BP-12a's canSend in full, built the way tests/support/gate.ts gateWorld
 * builds it (D145: the helper is adapted to the real schema, the assertions are not): the
 * founder's Gmail connected through BP-03e (connectMailbox) with a reply check that just ran
 * against the fake Gmail (capture healthy at T0), legal identity complete, the sending domain
 * passing, and the account's sequence approved through BP-09 (approveSequence, opened evidence)
 * with the footer composed by composeManualEmail. The person is region us, email valid.
 * The control test "passes canSend when nothing is suppressed" keeps this fixture honest.
 */
export async function seedReadyToSend(db: Db, email = "dana@brightwell.example.com"): Promise<Seeded & { stepId: string; mailboxId: string }> {
  const ws = await wsOf(db);
  const ctx = ownerCtx(ws);
  // The signed-in founder as sign-in records it (the gate's Owner check, the footer's mailto).
  await db.raw.query("insert into settings_local (name, value) values ('founder_email', $1::jsonb) on conflict (name) do nothing", [JSON.stringify(FOUNDER)]);
  await db.query(
    "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months, sender_name) values ($1, $2, $3, $4, $5, $6) on conflict do nothing",
    [ws, LEGAL.legal_entity, LEGAL.postal_address, LEGAL.privacy_url, LEGAL.retention_months, SENDER.name],
  );
  // BP-03e: the founder's Gmail connected, scopes granted.
  const scopes = [SCOPE.profile, SCOPE.driveAppData, SCOPE.gmailSend, SCOPE.gmailReadonly];
  const conn = await connectMailbox(db, ctx, { address: FOUNDER, scopesGranted: scopes, nowMs: T0 });
  if (!conn.ok || !conn.data) throw new Error(`seedReadyToSend: connectMailbox failed: ${JSON.stringify(conn)}`);
  const mailboxId = conn.data.mailboxId;
  await db.raw.query("update mailboxes set time_zone = $2 where id = $1", [mailboxId, READY_ZONE]);
  // BP-11: the sending domain passes every check.
  await db.raw.query(
    `insert into sending_domains (domain, spf, dkim, dmarc, spf_reason, dkim_reason, dmarc_reason, dkim_selector, signing_confirmed_at, checked_at)
     values ($1, 'pass', 'pass', 'pass', 'ok', 'ok', 'ok', 'google', ${TS(2)}, ${TS(2)})
     on conflict (lower(domain)) do update set spf = 'pass', dkim = 'pass', dmarc = 'pass', spf_reason = 'ok', dkim_reason = 'ok',
       dmarc_reason = 'ok', dkim_selector = 'google', signing_confirmed_at = excluded.signing_confirmed_at, checked_at = excluded.checked_at`,
    [FOUNDER.split("@")[1], T0 - HOUR],
  );
  // BP-03e: a reply check that just ran (capture healthy at T0) against the stateful fake Gmail.
  const fake = new FakeGmail({ address: FOUNDER, nowMs: () => T0 });
  const token = { accessToken: "ya29.TESTONLY", scopes, email: FOUNDER, expiresAtMs: T0 + HOUR };
  const gmail = new GmailAdapter({ transport: fake.transport(), getToken: () => token, nowMs: () => T0 });
  await runReplyCheck(db, mailboxId, { gmail, nowMs: T0 });
  // BP-05a/BP-07/BP-09: account, person and a one-step sequence pinned to the mailbox, approved.
  const domain = email.split("@")[1];
  const o = await seedOutreach(db, {
    ws,
    company: domain.split(".")[0],
    domain,
    mailboxId,
    people: [{ email, name: "Dana Reyes", region: "us" }],
    steps: [{ channel: "email", dayOffset: 0, subject: "support onboarding", body: "Hi Dana,\n\nOne question about onboarding.\n\nAvery" }],
    approve: true,
  });
  const stepId = o.steps[0].id;
  ready = { gmail, token };
  return { ws, accountId: o.accountId, personId: o.people[0].id, email: o.people[0].email, stepId, mailboxId };
}

/** RFC 3464 delivery status notification for one of our sends. */
export function dsn(opts: { messageId: string; to: string; status: string; action?: string; diagnostic?: string }): string {
  return [
    "From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
    `To: ${FOUNDER}`,
    "Subject: Delivery Status Notification (Failure)",
    'Content-Type: multipart/report; report-type=delivery-status; boundary="b1"',
    "",
    "--b1",
    "Content-Type: text/plain",
    "",
    `Your message wasn't delivered to ${opts.to}.`,
    "--b1",
    "Content-Type: message/delivery-status",
    "",
    "Reporting-MTA: dns; googlemail.com",
    "",
    `Original-Recipient: rfc822;${opts.to}`,
    `Final-Recipient: rfc822;${opts.to}`,
    `Action: ${opts.action ?? "failed"}`,
    `Status: ${opts.status}`,
    `Diagnostic-Code: smtp; ${opts.diagnostic ?? opts.status}`,
    "",
    "--b1",
    "Content-Type: text/rfc822-headers",
    "",
    `Message-ID: ${opts.messageId}`,
    `From: ${FOUNDER}`,
    `To: ${opts.to}`,
    "Subject: support onboarding",
    "--b1--",
    "",
  ].join("\r\n");
}

/** A non-RFC 3464 bounce (no delivery-status part): only X-Failed-Recipients and a quoted body. */
export function legacyBounce(opts: { to: string; messageId?: string }): string {
  return [
    "From: postmaster@mail.prospect.example",
    `To: ${FOUNDER}`,
    "Subject: Undeliverable: support onboarding",
    `X-Failed-Recipients: ${opts.to}`,
    "Content-Type: text/plain",
    "",
    "This message was created automatically by mail delivery software.",
    "A message that you sent could not be delivered to one or more of its recipients.",
    `  ${opts.to}: 550 5.1.1 user unknown`,
    "",
    "------ This is a copy of the message, including all the headers. ------",
    ...(opts.messageId ? [`Message-ID: ${opts.messageId}`] : []),
    "Subject: support onboarding",
    "",
  ].join("\r\n");
}
