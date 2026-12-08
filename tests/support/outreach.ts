// Shared tests-ahead helper for BP-10 to BP-12b (D431, D441, D451, D461): one place that seeds
// the rows those prompts read but earlier prompts build (accounts and people from BP-05a,
// sequences / sequence_steps / message_bodies / legal_identity from BP-07, approvals from BP-09,
// BP-03e's mailbox), using the DATA_MODEL §3 table and column names. When an earlier prompt
// names a column differently, fix it HERE (one file) and record it in that prompt's D# block;
// never change an assertion to fit the code (D140).
//
// Columns a LATER prompt adds (people.time_zone, accounts.hq_time_zone from BP-12b;
// sequences.mailbox_id from BP-12a) are written only when a test passes them, so an earlier
// prompt's tests never fail on a later prompt's column.
//
// Upstream functions the tests call are re-exported from tests/support/seams.ts for the same
// reason. Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).
import { openMemoryDb, type Db } from "./db";
import { approveSequence } from "./seams";
import { readLegalIdentity } from "../../src/lib/legal/identity";
import { composeManualEmail } from "../../src/lib/manual/actions";

// D463: BP-07 makes a step ready only when its body carries the full footer (GC-F1), so a seeded
// body carries it too whenever the workspace has a legal identity (as the drafting path leaves it).
async function withFooter(db: Db, ws: string, body: string, region: Region = "unknown"): Promise<string> {
  const li = await readLegalIdentity(db, ws);
  return li ? composeManualEmail(body, li, FOUNDER, region) : body;
}

export const T0 = Date.parse("2026-12-07T17:00:00.000Z"); // Monday 09:00 in Los Angeles
export const FOUNDER = "founder@example.com";
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

export type Region = "us" | "eu" | "uk" | "ca" | "other" | "unknown";
export type StepStatus =
  | "draft"
  | "ready"
  | "approved"
  | "scheduled"
  | "preflight"
  | "sending"
  | "sent"
  | "failed_not_sent"
  | "send_unknown"
  | "cancelled"
  | "blocked"
  | "to_paste"
  | "pasted"
  | "marked_sent";
export type Channel = "email" | "linkedin_connect_note" | "linkedin_message";

export interface Ctx {
  role: "owner";
  ws: string;
  actorId: null;
}

export const idem = (k: string) => `${k}:${globalThis.crypto.randomUUID()}`;

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function ownerCtx(db: Db): Promise<Ctx> {
  // The signed-in founder (FOUNDER), as sign-in records it on this device (settings_local
  // founder_email): the manual path's footer and mailto link use it with no mailbox connected.
  await db.raw.query("insert into settings_local (name, value) values ('founder_email', $1::jsonb) on conflict (name) do nothing", [JSON.stringify(FOUNDER)]);
  return { role: "owner", ws: await wsOf(db), actorId: null };
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(sql, params)).rows[0].n);
}

export async function auditCount(db: Db, action: string): Promise<number> {
  return count(db, "select count(*)::int as n from audit_log where action = $1", [action]);
}

export async function changeCounter(db: Db): Promise<string> {
  return (await db.query<{ v: string }>("select value as v from app_meta where name = 'change_counter'")).rows[0].v;
}

export interface PersonSeed {
  name?: string;
  email?: string;
  region?: Region;
  /** IANA zone from a sourced fact (BP-12b column, D461); null = unknown; omitted = not written. */
  timeZone?: string | null;
  ukSoleTrader?: boolean;
}

export interface StepSeed {
  channel?: Channel;
  dayOffset?: number;
  status?: StepStatus;
  subject?: string;
  body?: string;
  /** Who the step goes to: index into `people` (default 0). */
  person?: number;
}

export interface OutreachSeed {
  ws?: string;
  company?: string;
  domain?: string;
  /** Account HQ zone (BP-12b column, D461); omitted = not written. */
  hqTimeZone?: string | null;
  people?: PersonSeed[];
  steps?: StepSeed[];
  /** BP-03e mailbox the sequence is pinned to (GC-B4; BP-12a column, D451); omitted = not written. */
  mailboxId?: string;
  /** Approve the whole sequence through BP-09's approveSequence (the only write path). */
  approve?: boolean;
}

export interface Outreach {
  ws: string;
  accountId: string;
  people: Array<{ id: string; email: string; name: string }>;
  sequenceId: string;
  steps: Array<{ id: string; stepNo: number; channel: Channel }>;
}

export const DEFAULT_STEPS: StepSeed[] = [
  { channel: "email", dayOffset: 0, subject: "Quick question about onboarding at Acme", body: "Hi Dana, saw your onboarding docs. Worth a call?" },
  { channel: "email", dayOffset: 4, subject: "Quick question about onboarding at Acme", body: "Following up on my note." },
  { channel: "email", dayOffset: 9, subject: "Quick question about onboarding at Acme", body: "Last note from me." },
];

async function insertRow(db: Db, table: string, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  const params = cols.map((_, i) => "$" + String(i + 1)).join(", ");
  await db.raw.query("insert into " + table + " (" + cols.join(", ") + ") values (" + params + ")", Object.values(row));
}

/** Seed an account, its people and one sequence (steps `ready`, or approved via BP-09). */
export async function seedOutreach(db: Db, o: OutreachSeed = {}): Promise<Outreach> {
  const ws = o.ws ?? (await wsOf(db));
  // D442: BP-07's guards (a step becomes ready only with the full footer, GC-F1) belong to the
  // drafting path; a fixture writes the rows as that path would leave them, so triggers and
  // foreign-key checks are off while seeding and back on before any code under test runs.
  await db.raw.query("set session_replication_role = replica");
  try {
    return await seedRows(db, o, ws);
  } finally {
    await db.raw.query("set session_replication_role = origin");
  }
}

async function seedRows(db: Db, o: OutreachSeed, ws: string): Promise<Outreach> {
  const accountId = globalThis.crypto.randomUUID();
  await insertRow(db, "accounts", {
    id: accountId,
    workspace_id: ws,
    name: o.company ?? "Acme",
    domain_norm: o.domain ?? "acme.example",
    status: "awaiting_owner",
    ...(o.hqTimeZone !== undefined ? { hq_time_zone: o.hqTimeZone } : {}),
  });
  const people: Outreach["people"] = [];
  const regions: Region[] = [];
  for (const [i, p] of (o.people?.length ? o.people : [{}]).entries()) {
    const id = globalThis.crypto.randomUUID();
    const name = p.name ?? (i === 0 ? "Dana Reyes" : "Person " + String(i + 1));
    const email = (p.email ?? (i === 0 ? "dana@example.com" : "person" + String(i + 1) + "@example.com")).toLowerCase();
    await insertRow(db, "people", {
      id,
      workspace_id: ws,
      account_id: accountId,
      name,
      email,
      email_status: "valid",
      region: p.region ?? "us",
      ...(p.ukSoleTrader !== undefined ? { uk_sole_trader: p.ukSoleTrader } : {}),
      ...(p.timeZone !== undefined ? { time_zone: p.timeZone } : {}),
    });
    people.push({ id, email, name });
    regions.push(p.region ?? "us");
  }
  const sequenceId = globalThis.crypto.randomUUID();
  await insertRow(db, "sequences", {
    id: sequenceId,
    workspace_id: ws,
    account_id: accountId,
    version: 1,
    status: "active",
    ...(o.mailboxId ? { mailbox_id: o.mailboxId } : {}),
  });
  const seeds = o.steps ?? DEFAULT_STEPS;
  const steps: Outreach["steps"] = [];
  for (const [i, s] of seeds.entries()) {
    const id = globalThis.crypto.randomUUID();
    const channel = s.channel ?? "email";
    await insertRow(db, "sequence_steps", {
      id,
      workspace_id: ws,
      sequence_id: sequenceId,
      person_id: people[s.person ?? 0].id,
      step_no: i + 1,
      day_offset: s.dayOffset ?? i * 4,
      channel,
      status: "ready",
      idempotency_key: "seed:" + id,
    });
    await insertRow(db, "message_bodies", {
      workspace_id: ws,
      step_id: id,
      subject: s.subject ?? DEFAULT_STEPS[0].subject,
      body: await withFooter(db, ws, s.body ?? DEFAULT_STEPS[Math.min(i, 2)].body ?? "", regions[s.person ?? 0]),
      author: "agent",
    });
    steps.push({ id, stepNo: i + 1, channel });
  }
  if (o.approve) {
    // D463: BP-09 asks the Owner to open the evidence of an unusual sequence before approving;
    // the seed records that the founder opened it (review_actions.opened_evidence), as the deck does.
    await db.raw.query(
      "insert into review_actions (workspace_id, subject_type, subject_id, subject_version, verdict, opened_evidence) values ($1, 'step', $2, 1, 'approve', true) on conflict (subject_id, subject_version) do nothing",
      [ws, sequenceId],
    );
    await db.raw.query("set session_replication_role = origin");
    const r = await approveSequence(db, { role: "owner", ws, actorId: null }, { sequenceId, version: 1, idempotencyId: idem("approve") });
    if (!r.ok) throw new Error("seedOutreach: approveSequence failed: " + JSON.stringify(r));
    await db.raw.query("set session_replication_role = replica");
  }
  // Statuses past "approved" (to_paste, pasted, scheduled, ...) are one test's fixture, set
  // after the approval the way the earlier prompts' code would leave them.
  for (const [i, s] of seeds.entries()) {
    if (s.status && s.status !== "ready" && s.status !== "approved") {
      await db.raw.query("update sequence_steps set status = $2 where id = $1", [steps[i].id, s.status]);
    }
  }
  return { ws, accountId, people, sequenceId, steps };
}

/** A complete legal identity row (BP-07's table; BP-11's form writes the same columns). */
export const LEGAL = {
  legalEntity: "Lane Labs, Inc.",
  postalAddress: "100 Market St, San Francisco, CA 94105",
  privacyUrl: "https://docs.getonlane.com/privacy",
  retentionMonths: 12,
};

export async function seedLegalIdentity(db: Db, ws?: string): Promise<void> {
  await insertRow(db, "legal_identity", {
    workspace_id: ws ?? (await wsOf(db)),
    legal_entity: LEGAL.legalEntity,
    postal_address: LEGAL.postalAddress,
    privacy_url: LEGAL.privacyUrl,
    retention_months: LEGAL.retentionMonths,
  });
}

export async function stepStatus(db: Db, stepId: string): Promise<StepStatus> {
  return (await db.query<{ status: StepStatus }>("select status from sequence_steps where id = $1", [stepId])).rows[0].status;
}

export async function accountStatus(db: Db, accountId: string): Promise<string> {
  return (await db.query<{ status: string }>("select status from accounts where id = $1", [accountId])).rows[0].status;
}

export { openMemoryDb, type Db };
