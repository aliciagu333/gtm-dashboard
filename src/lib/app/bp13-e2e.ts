/**
 * BP-13 e2e fixtures (client-only). Loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build (readE2EConfig), never in normal use.
 * `seedBp13` brings the browser database to the state each BP-13 e2e row needs:
 *
 *   manualSent N   the manual path chosen, a legal identity, N emails to one account marked sent
 *                  earlier today plus one "Copy email" item on that account, and the daily job's
 *                  "Did anyone reply or ask you to stop?" question opened for each sent item
 *   healthPause    the founder's mailbox, paused by the health guard (applyHealthAction)
 *   hardBounce     a hard-bounced contact (address invalid, steps stopped, address suppressed),
 *                  with a colleague at the same account when otherContact is true
 *   suppressed     people already on the opt-out list (through suppressIn)
 *
 * Fixture rows are written with triggers off for that transaction only (as bp11-e2e.ts does);
 * the state changes under test use the real functions. Fixed write keys make a reload a no-op.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";

export interface Bp13Seed {
  manualSent?: number;
  healthPause?: boolean;
  hardBounce?: { otherContact: boolean };
  suppressed?: Array<{ name: string; email: string }>;
}

const uuid = (): string => crypto.randomUUID();

async function insertRow(db: PgClient, table: string, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  await db.query(`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
}

async function seedManualSent(db: Db, ws: string, n: number, nowMs: number): Promise<void> {
  const { seedBp11ForE2E } = await import("./bp11-e2e");
  await seedBp11ForE2E(db, ws, { sendMode: "manual", legalIdentity: true }, { page: "home", nowMs });
  await db.writeOnce(`e2e-bp13-manual:${ws}`, async (tx) => {
    await tx.query("set local session_replication_role = replica");
    const accountId = uuid();
    await insertRow(tx, "accounts", { id: accountId, workspace_id: ws, name: "Cobalt", domain_norm: "cobalt.example", status: "awaiting_owner" });
    const personId = uuid();
    await insertRow(tx, "people", { id: personId, workspace_id: ws, account_id: accountId, name: "Ana Ortiz", email: "ana@cobalt.example", email_status: "valid", region: "us" });
    const sequenceId = uuid();
    await insertRow(tx, "sequences", { id: sequenceId, workspace_id: ws, account_id: accountId, version: 1, status: "approved" });
    for (let i = 0; i <= n; i++) {
      const id = uuid();
      const sent = i < n;
      await insertRow(tx, "sequence_steps", {
        id,
        workspace_id: ws,
        sequence_id: sequenceId,
        person_id: personId,
        step_no: i + 1,
        day_offset: 0,
        channel: "email",
        status: sent ? "marked_sent" : "to_paste",
        idempotency_key: `seed:${id}`,
      });
      await insertRow(tx, "message_bodies", { workspace_id: ws, step_id: id, subject: `Quick question ${i + 1} about Cobalt`, body: "Hi Ana, worth a call?", author: "agent" });
      if (sent) await tx.query("update sequence_steps set sent_at = to_timestamp($2 / 1000.0) where id = $1", [id, nowMs - 60_000 * (n - i)]);
    }
  });
  const { openManualReplyChecks } = await import("@/lib/manual/actions");
  await openManualReplyChecks(db, { ws, nowMs });
}

async function seedHealthPause(db: Db, ws: string, email: string, nowMs: number): Promise<void> {
  const paused = await db.query<{ n: number }>("select count(*)::int as n from health_events where action = 'pause'");
  if (Number(paused.rows[0].n) > 0) return;
  let mb = await db.query<{ id: string }>("select id from mailboxes where workspace_id = $1 order by created_at limit 1", [ws]);
  if (!mb.rows[0]) {
    const [{ connectMailbox }, { GMAIL_SCOPES, SIGNIN_SCOPES }] = await Promise.all([import("@/lib/mail/mailbox"), import("@/lib/auth/scopes")]);
    await connectMailbox(db, { role: "owner", ws, actorId: null }, { address: email, scopesGranted: [...new Set([...SIGNIN_SCOPES, ...GMAIL_SCOPES])], nowMs });
    mb = await db.query<{ id: string }>("select id from mailboxes where workspace_id = $1 order by created_at limit 1", [ws]);
  }
  const { applyHealthAction } = await import("@/lib/health/guard");
  await applyHealthAction(db, ws, { mailboxId: mb.rows[0].id, action: "pause_mailbox", metric: "bounce", nowMs, value: 3.9 });
}

async function seedHardBounce(db: Db, ws: string, otherContact: boolean): Promise<void> {
  const bounced = "dana@brightwell.example.com";
  await db.writeOnce(`e2e-bp13-bounce:${ws}`, async (tx) => {
    await tx.query("set local session_replication_role = replica");
    const accountId = uuid();
    await insertRow(tx, "accounts", { id: accountId, workspace_id: ws, name: "Brightwell", domain_norm: "brightwell.example.com", status: "awaiting_owner" });
    const personId = uuid();
    await insertRow(tx, "people", { id: personId, workspace_id: ws, account_id: accountId, name: "Dana Reyes", email: bounced, email_status: "invalid", region: "us" });
    if (otherContact) {
      await insertRow(tx, "people", { id: uuid(), workspace_id: ws, account_id: accountId, name: "Kim Lee", email: "kim@brightwell.example.com", email_status: "valid", region: "us" });
    }
    const sequenceId = uuid();
    await insertRow(tx, "sequences", { id: sequenceId, workspace_id: ws, account_id: accountId, version: 1, status: "approved" });
    for (let i = 0; i < 3; i++) {
      const id = uuid();
      await insertRow(tx, "sequence_steps", {
        id,
        workspace_id: ws,
        sequence_id: sequenceId,
        person_id: personId,
        step_no: i + 1,
        day_offset: i * 4,
        channel: "email",
        status: "cancelled",
        cancel_reason: "hard_bounce",
        idempotency_key: `seed:${id}`,
      });
    }
  });
  await db.writeOnce(`e2e-bp13-bounce-suppress:${ws}`, async (tx) => {
    const { suppressIn } = await import("@/lib/suppression/suppress");
    await suppressIn(tx, ws, { email: bounced }, "hard_bounce", { source: "bounce" });
  });
}

async function seedSuppressed(db: Db, ws: string, list: Array<{ name: string; email: string }>): Promise<void> {
  await db.writeOnce(`e2e-bp13-suppressed:${ws}`, async (tx) => {
    await tx.query("set local session_replication_role = replica");
    for (const p of list) {
      const accountId = uuid();
      const domain = p.email.toLowerCase().split("@")[1] ?? "example.com";
      await insertRow(tx, "accounts", { id: accountId, workspace_id: ws, name: domain, domain_norm: domain, status: "awaiting_owner" });
      await insertRow(tx, "people", { id: uuid(), workspace_id: ws, account_id: accountId, name: p.name, email: p.email.toLowerCase(), email_status: "valid", region: "us" });
    }
  });
  await db.writeOnce(`e2e-bp13-suppressed-add:${ws}`, async (tx) => {
    const { suppressIn } = await import("@/lib/suppression/suppress");
    for (const p of list) await suppressIn(tx, ws, { email: p.email.toLowerCase() }, "dnc_manual", { via: "list" });
  });
}

export async function seedBp13ForE2E(db: Db, ws: string, seed: Bp13Seed, o: { email: string; nowMs: number }): Promise<void> {
  if (seed.manualSent) await seedManualSent(db, ws, seed.manualSent, o.nowMs);
  if (seed.healthPause) await seedHealthPause(db, ws, o.email, o.nowMs);
  if (seed.hardBounce) await seedHardBounce(db, ws, seed.hardBounce.otherContact);
  if (seed.suppressed?.length) await seedSuppressed(db, ws, seed.suppressed);
}
