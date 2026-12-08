/**
 * BP-11 e2e seeding (client-only, loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build; never in normal use). Brings the browser
 * database to the state the BP-11 e2e config asks for. Every part checks first, so a reload
 * with the same config writes nothing (TRACKER.item asserts the change counter stays put).
 *
 *   setupAt       setup steps before it are done (pre-seed stage + hypothesis for step 0;
 *                 "legal" also chooses the manual path, so the health step is done)
 *   sendMode      the inbox choice, through the real chooseSendMode action
 *   legalIdentity a complete legal_identity row
 *   outreach      accounts, people, sequences, steps and bodies in plain SQL, the way
 *                 tests/support/outreach.ts seeds them (approve = steps 'approved'; later
 *                 statuses set after that), since BP-07/BP-09's write paths are other prompts'
 *   manualSentYesterday  that many manual emails marked sent 24 h ago (opens "Any replies?")
 *   gmailConnected (setup page) a connected mailbox for the founder's address
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig, E2EOutreachSeed } from "./fakes-bridge";
import { seedSetupForE2E } from "./setup-view";
import { seedStageForE2E } from "./stage-view";

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const uuid = (): string => crypto.randomUUID();

async function one(db: Db, sql: string, params: unknown[]): Promise<number> {
  return Number((await db.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0);
}

async function insertRow(db: PgClient, table: string, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  const params = cols.map((_, i) => `$${i + 1}`).join(", ");
  await db.query(`insert into ${table} (${cols.join(", ")}) values (${params})`, Object.values(row));
}

/** Steps before `setupAt` are done, through the real actions (idempotent ids). */
async function seedSetupAt(db: Db, ws: string, cfg: E2EConfig, nowMs: number): Promise<void> {
  // BP-10's "first_value" stops right after step 2 (setup-view.ts seeds it); a stage would end first value.
  if (!cfg.setupAt || cfg.setupAt === "first_value") return;
  const base: E2EConfig = { ...cfg, setup: "complete", stage: cfg.stage ?? "pre_seed" };
  await seedSetupForE2E(db, ws, base);
  await seedStageForE2E(db, ws, base);
  const step0 = await import("@/lib/research/step0");
  if (!(await step0.isStep0Done(db, ws))) {
    await step0.saveHypothesis(db, ownerCtx(ws), {
      customerType: "support teams at software companies",
      problem: "slow answers to customer questions",
      evidence: "three founders told us so",
      keepKillRule: "Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.",
      idempotencyId: `e2e-seed-step0:${ws}`,
    });
  }
  const mode = cfg.sendMode ?? (cfg.setupAt === "legal" ? "manual" : null);
  if (mode) await seedSendMode(db, ws, mode, nowMs);
}

async function seedSendMode(db: Db, ws: string, mode: "manual" | "gmail", _nowMs: number): Promise<void> {
  const { chooseSendMode, readSendMode } = await import("@/lib/setup/inbox");
  if ((await readSendMode(db, ws)) !== null) return;
  await chooseSendMode(db, ownerCtx(ws), { mode, idempotencyId: `e2e-seed-mode:${ws}` });
}

async function seedLegal(db: Db, ws: string): Promise<void> {
  if ((await one(db, "select count(*)::int as n from legal_identity where workspace_id = $1", [ws])) > 0) return;
  await db.writeOnce(`e2e-seed-legal:${ws}`, (tx) =>
    insertRow(tx, "legal_identity", {
      workspace_id: ws,
      legal_entity: "Lane Labs, Inc.",
      postal_address: "100 Market St, San Francisco, CA 94105",
      privacy_url: "https://docs.getonlane.com/privacy",
      retention_months: 12,
    }),
  );
}

const DEFAULT_BODIES = ["Hi Dana, saw your onboarding docs. Worth a call?", "Following up on my note.", "Last note from me."];

async function seedOneOutreach(db: PgClient, ws: string, o: E2EOutreachSeed, index: number): Promise<void> {
  const accountId = uuid();
  await insertRow(db, "accounts", {
    id: accountId,
    workspace_id: ws,
    name: o.company ?? "Acme",
    domain_norm: index === 0 ? "acme.example" : `account${index + 1}.example`,
    status: "awaiting_owner",
  });
  const people: string[] = [];
  for (const [i, p] of (o.people?.length ? o.people : [{}]).entries()) {
    const id = uuid();
    await insertRow(db, "people", {
      id,
      workspace_id: ws,
      account_id: accountId,
      name: p.name ?? (i === 0 ? "Dana Reyes" : `Person ${i + 1}`),
      email: (p.email ?? (i === 0 ? "dana@example.com" : `person${i + 1}@example.com`)).toLowerCase(),
      email_status: "valid",
      region: p.region ?? "us",
      ...(p.timeZone ? { time_zone: p.timeZone } : {}),
    });
    people.push(id);
  }
  const sequenceId = uuid();
  await insertRow(db, "sequences", { id: sequenceId, workspace_id: ws, account_id: accountId, version: 1, status: o.approve ? "approved" : "active" });
  const seeds = o.steps?.length ? o.steps : [{}, {}, {}];
  for (const [i, s] of seeds.entries()) {
    const id = uuid();
    const status = s.status ?? (o.approve ? "approved" : "ready");
    await insertRow(db, "sequence_steps", {
      id,
      workspace_id: ws,
      sequence_id: sequenceId,
      person_id: people[0],
      step_no: i + 1,
      day_offset: s.dayOffset ?? i * 4,
      channel: "email",
      status,
      idempotency_key: `seed:${id}`,
    });
    await insertRow(db, "message_bodies", {
      workspace_id: ws,
      step_id: id,
      subject: s.subject ?? "Quick question about onboarding at Acme",
      body: s.body ?? DEFAULT_BODIES[Math.min(i, 2)],
      author: "agent",
    });
  }
}

/** Manual emails marked sent 24 h ago, on their own account, so today's "Any replies?" check is open. */
async function seedSentYesterday(db: PgClient, ws: string, n: number, nowMs: number): Promise<void> {
  const accountId = uuid();
  await insertRow(db, "accounts", { id: accountId, workspace_id: ws, name: "Birch", domain_norm: "birch.example", status: "awaiting_owner" });
  const personId = uuid();
  await insertRow(db, "people", { id: personId, workspace_id: ws, account_id: accountId, name: "Sam Lee", email: "sam@birch.example", email_status: "valid", region: "us" });
  const sequenceId = uuid();
  await insertRow(db, "sequences", { id: sequenceId, workspace_id: ws, account_id: accountId, version: 1, status: "approved" });
  for (let i = 0; i < n; i++) {
    const id = uuid();
    await insertRow(db, "sequence_steps", {
      id,
      workspace_id: ws,
      sequence_id: sequenceId,
      person_id: personId,
      step_no: i + 1,
      day_offset: i * 4,
      channel: "email",
      status: "marked_sent",
      idempotency_key: `seed:${id}`,
    });
    await insertRow(db, "message_bodies", { workspace_id: ws, step_id: id, subject: "Quick question about Birch", body: "Hi Sam, worth a call?", author: "agent" });
  }
  await db.query("update sequence_steps set sent_at = to_timestamp($2 / 1000.0) where sequence_id = $1", [sequenceId, nowMs - 24 * 3_600_000]);
}

async function seedOutreach(db: Db, ws: string, cfg: E2EConfig, nowMs: number): Promise<void> {
  if (!cfg.outreach?.length && !cfg.manualSentYesterday) return;
  if ((await one(db, "select count(*)::int as n from sequences where workspace_id = $1", [ws])) > 0) return;
  // As tests/support/outreach.ts (D442): BP-07's drafting guards belong to the drafting path, so
  // triggers and foreign-key checks are off while the fixture rows are written (this
  // transaction only: `set local`), then back on. One exactly-once write: a reload is a no-op.
  await db.writeOnce(`e2e-seed-outreach:${ws}`, async (tx) => {
    await tx.query("set local session_replication_role = replica");
    for (const [i, o] of (cfg.outreach ?? []).entries()) await seedOneOutreach(tx, ws, o, i);
    if (cfg.manualSentYesterday) await seedSentYesterday(tx, ws, cfg.manualSentYesterday, nowMs);
  });
}

/** The setup page's connected mailbox (Settings and Today connect theirs in GtmApp). */
async function seedMailbox(db: Db, ws: string, address: string, nowMs: number): Promise<void> {
  if ((await one(db, "select count(*)::int as n from mailboxes where workspace_id = $1", [ws])) > 0) return;
  const [{ connectMailbox }, { GMAIL_SCOPES, SIGNIN_SCOPES }] = await Promise.all([import("@/lib/mail/mailbox"), import("@/lib/auth/scopes")]);
  await connectMailbox(db, ownerCtx(ws), { address, scopesGranted: [...new Set([...SIGNIN_SCOPES, ...GMAIL_SCOPES])], nowMs });
}

export async function seedBp11ForE2E(db: Db, ws: string, cfg: E2EConfig, o: { page: string; nowMs: number }): Promise<void> {
  await seedSetupAt(db, ws, cfg, o.nowMs);
  if (cfg.sendMode && !cfg.setupAt) await seedSendMode(db, ws, cfg.sendMode, o.nowMs);
  if (cfg.legalIdentity) await seedLegal(db, ws);
  await seedOutreach(db, ws, cfg, o.nowMs);
  if (o.page === "setup" && cfg.gmailConnected) await seedMailbox(db, ws, cfg.email ?? "founder@example.com", o.nowMs);
}
