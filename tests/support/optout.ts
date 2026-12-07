// BP-13 test support (tests-ahead draft): seeds for the opt-out, suppression, bounce and health
// tests. Tables come from earlier prompts (accounts/people BP-05a, sequences/sequence_steps
// BP-07, mailboxes/sends/reply_checks/replies BP-03e, sending_domains BP-11, health_events and
// the pause columns BP-12a); BP-13 adds only the bounce columns and settings_local.restore_hold
// (D470). Column names follow docs/spec/DATA_MODEL.md; the builder may adapt a seed to the real
// columns (a helper may change, an assertion may not, D145).
import type { Db } from "./db";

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

/** One account with one person (email_status valid). */
export async function seedPerson(
  db: Db,
  opts: { email?: string; name?: string; accountId?: string; domain?: string } = {},
): Promise<Seeded> {
  const ws = await wsOf(db);
  const email = opts.email ?? "dana@brightwell.example.com";
  const domain = opts.domain ?? email.split("@")[1];
  const accountId =
    opts.accountId ??
    (
      await db.query<{ id: string }>(
        "insert into accounts (workspace_id, domain_norm, status) values ($1, $2, 'in_sequence') returning id",
        [ws, domain],
      )
    ).rows[0].id;
  const personId = (
    await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status) values ($1, $2, $3, 'Head of Support', $4, 'valid') returning id",
      [ws, accountId, opts.name ?? "Dana Reyes", email],
    )
  ).rows[0].id;
  return { ws, accountId, personId, email };
}

let keySeq = 0;
/** One step per status for the person, on the account's live sequence (created if missing). */
export async function seedSteps(db: Db, p: Seeded, statuses: string[], channel = "email"): Promise<string[]> {
  const existing = await db.query<{ id: string }>("select id from sequences where account_id = $1 limit 1", [p.accountId]);
  const seqId =
    existing.rows[0]?.id ??
    (
      await db.query<{ id: string }>(
        "insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'approved') returning id",
        [p.ws, p.accountId],
      )
    ).rows[0].id;
  const ids: string[] = [];
  for (const [i, status] of statuses.entries()) {
    const r = await db.query<{ id: string }>(
      "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id",
      [p.ws, seqId, p.personId, i + 1, i * 3, channel, status, `bp13-k-${++keySeq}`],
    );
    ids.push(r.rows[0].id);
  }
  return ids;
}

export async function stepStatuses(db: Db, personId: string): Promise<string[]> {
  return (await db.query<{ status: string }>("select status from sequence_steps where person_id = $1 order by step_no", [personId])).rows.map((r) => r.status);
}

/** A mailbox (BP-03e) on a sending domain (BP-11), ramp past its start. */
export async function seedMailbox(db: Db, opts: { address?: string; cleanDays?: number; dailyCap?: number } = {}): Promise<{ mailboxId: string; domainId: string }> {
  const address = opts.address ?? FOUNDER;
  const domain = address.split("@")[1];
  const domainId = (await db.query<{ id: string }>("insert into sending_domains (domain) values ($1) returning id", [domain])).rows[0].id;
  const mailboxId = (
    await db.query<{ id: string }>(
      "insert into mailboxes (address, provider, daily_cap, clean_days) values ($1, 'gmail', $2, $3) returning id",
      [address, opts.dailyCap ?? 25, opts.cleanDays ?? 9],
    )
  ).rows[0].id;
  return { mailboxId, domainId };
}

let sendSeq = 0;
/** `n` sent emails from the mailbox at `atMs` (each its own Message-ID and recipient). */
export async function seedSends(db: Db, mailboxId: string, n: number, atMs: number, opts: { to?: string; personId?: string | null } = {}): Promise<Array<{ id: string; messageId: string }>> {
  const out: Array<{ id: string; messageId: string }> = [];
  for (let i = 0; i < n; i++) {
    const k = ++sendSeq;
    const messageId = `<bp13-${k}@lane-labs.example>`;
    const r = await db.query<{ id: string }>(
      `insert into sends (mailbox_id, kind, status, send_key, message_id, to_address, person_id, attempted_at) values ($1, 'first_touch', 'sent', $2, $3, $4, $5, ${TS(6)}) returning id`,
      [mailboxId, `bp13-send-${k}`, messageId, opts.to ?? `p${k}@prospect${k}.example`, opts.personId ?? null, atMs],
    );
    out.push({ id: r.rows[0].id, messageId });
  }
  return out;
}

/**
 * A step that passes BP-12a's canSend in full (approval with content hash, mailbox authorised by
 * the Owner, domain passing, legal identity, region us, reply capture healthy, inside the window).
 * BUILDER: fill in BP-12a's real ready-to-send rows here. The control test "passes canSend when
 * nothing is suppressed" keeps this fixture honest, so a suppression test can never pass only
 * because some earlier check failed.
 */
export async function seedReadyToSend(db: Db, email = "dana@brightwell.example.com"): Promise<Seeded & { stepId: string; mailboxId: string }> {
  const p = await seedPerson(db, { email });
  await db.query("update people set region = 'us' where id = $1", [p.personId]);
  await db.query(
    "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months) values ($1, $2, $3, $4, $5)",
    [p.ws, LEGAL.legal_entity, LEGAL.postal_address, LEGAL.privacy_url, LEGAL.retention_months],
  );
  const { mailboxId } = await seedMailbox(db);
  await db.query(`update sending_domains set spf = 'pass', dkim = 'pass', dmarc = 'pass', signing_confirmed_at = ${TS(1)}, checked_at = ${TS(1)}`, [T0 - HOUR]);
  const [stepId] = await seedSteps(db, p, ["scheduled"]);
  await db.query(
    "insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'support onboarding', $3, 'agent')",
    [p.ws, stepId, `Hi Dana,\n\nOne question about onboarding.\n\nAvery\n\n${FOOTER_TEXT}`],
  );
  await db.query(`update sequence_steps set scheduled_for = ${TS(2)} where id = $1`, [stepId, T0]);
  return { ...p, stepId, mailboxId };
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
