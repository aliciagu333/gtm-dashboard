// BP-29…BP-33 test helpers (P6b–P6d). Seeds write earlier prompts' tables by DATA_MODEL names
// (accounts, people, sequences, sequence_steps, replies, meetings, deals, suppression_global,
// notif_prefs, erasure_log). A builder may widen these helpers to the exact columns (D145), never an
// assertion. tests/db runs under tsx with no "@/" alias, so this file imports src by relative path.
import type { Db } from "./db";

export const DAY = 86_400_000;
export const MONTH = 30 * DAY;
/** Thursday 2026-12-10 17:00 UTC: the fixed "now" for P6b–P6d tests. */
export const T0 = Date.parse("2026-12-10T17:00:00Z");
export const FOUNDER_EMAIL = "founder@lane.example.com";

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export const ownerCtx = (ws: string, over: Record<string, unknown> = {}) => ({ role: "owner" as const, ws, actorId: null, ...over });

export const count = async (db: Db, sql: string, params: unknown[] = []) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) x`, params)).rows[0].n;

let seq = 0;
export async function seedAccount(db: Db, o: { status?: string; domain?: string } = {}) {
  const ws = await wsOf(db);
  const domain = o.domain ?? `later-${++seq}.example.com`;
  // A new account starts in universe (DATA_MODEL §4); a later state is written with triggers off, as
  // tests/support/accounts.ts does, so the seed does not need every gate's data (D145 helper widening).
  const id = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name, status) values ($1, $2, $2, 'universe') returning id", [ws, domain])).rows[0].id;
  const status = o.status ?? "queued";
  if (status !== "universe") {
    await db.query("set session_replication_role = replica");
    try {
      await db.query("update accounts set status = $2 where id = $1", [id, status]);
    } finally {
      await db.query("set session_replication_role = origin");
    }
  }
  return { ws, accountId: id, domain };
}

/** One person at a new (or given) account, first collected at `firstCollectedMs`. */
export async function seedPerson(db: Db, o: { accountId?: string; status?: string; firstCollectedMs?: number; name?: string; email?: string } = {}) {
  const acc = o.accountId ? { ws: await wsOf(db), accountId: o.accountId, domain: (await db.query<{ d: string }>("select domain_norm as d from accounts where id = $1", [o.accountId])).rows[0].d } : await seedAccount(db, { status: o.status });
  const email = o.email ?? `p${++seq}@${acc.domain}`;
  const personId = (
    await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status, first_collected_at) values ($1, $2, $3, 'Head of Support', $4, 'valid', to_timestamp($5 / 1000.0)) returning id",
      [acc.ws, acc.accountId, o.name ?? `Person ${seq}`, email, o.firstCollectedMs ?? T0],
    )
  ).rows[0].id;
  return { ...acc, personId, email };
}

/** An approved sequence with one scheduled email step to the person. */
export async function seedScheduledStep(db: Db, p: { ws: string; accountId: string; personId: string }, scheduledForMs = T0 + DAY) {
  const seqId = (await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'approved') returning id", [p.ws, p.accountId])).rows[0].id;
  const stepId = (
    await db.query<{ id: string }>(
      "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, scheduled_for, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'scheduled', to_timestamp($4 / 1000.0), $5) returning id",
      [p.ws, seqId, p.personId, scheduledForMs, `idem-${seqId}`],
    )
  ).rows[0].id;
  return { sequenceId: seqId, stepId };
}

export async function seedHumanReply(db: Db, p: { ws: string; personId: string }, atMs: number) {
  await db.query("insert into replies (workspace_id, person_id, provider_message_id, thread_id, from_address, intent, intent_by, status, received_at) values ($1, $2, gen_random_uuid()::text, gen_random_uuid()::text, 'prospect@example.com', 'interested', 'model', 'needs_owner', to_timestamp($3 / 1000.0))", [p.ws, p.personId, atMs]);
}

export async function seedMeeting(db: Db, p: { ws: string; accountId: string }, startsAtMs: number, status = "booked") {
  return (
    await db.query<{ id: string }>(
      "insert into meetings (workspace_id, account_id, starts_at, booking_source, external_id, status) values ($1, $2, to_timestamp($3 / 1000.0), 'manual', $4, $5) returning id",
      [p.ws, p.accountId, startsAtMs, `ext-${++seq}`, status],
    )
  ).rows[0].id;
}

export async function seedOpenDeal(db: Db, p: { ws: string; accountId: string }) {
  await db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'evaluation')", [p.ws, p.accountId]);
}

/** Many unengaged people at one account in one statement (fast path for batch tests). */
export async function seedManyPeople(db: Db, n: number, firstCollectedMs: number) {
  const a = await seedAccount(db, { status: "watch" });
  await db.query(
    "insert into people (workspace_id, account_id, name, title, email, email_status, first_collected_at) select $1, $2, 'Bulk ' || g, 'Ops', 'bulk' || g || '@' || $3, 'valid', to_timestamp($4 / 1000.0) from generate_series(1, $5) g",
    [a.ws, a.accountId, a.domain, firstCollectedMs, n],
  );
  return a;
}

/** A held meeting with one person at a meeting-stage account. */
export async function seedHeldMeeting(db: Db, o: { startsAtMs?: number; firstCollectedMs?: number } = {}) {
  const p = await seedPerson(db, { status: "meeting", firstCollectedMs: o.firstCollectedMs });
  const meetingId = await seedMeeting(db, p, o.startsAtMs ?? T0 - DAY, "held");
  return { ...p, meetingId };
}

export interface KitItem {
  id: string;
  section: "pains" | "questions" | "objections" | "talk_track" | "ask";
  text: string;
}

/**
 * BP-17's meeting_kits row; each item carries an id the rehearsal feedback must cite (D632).
 * `stage` is the kit stage (D601, D605: discovery … handoff), never the company stage.
 */
export async function seedKit(db: Db, o: { ws: string; meetingId: string; items: KitItem[]; kitStage?: string }) {
  const sections: Record<string, Array<{ id: string; text: string; claim_ids: string[] }>> = {};
  for (const it of o.items) (sections[it.section] ??= []).push({ id: it.id, text: it.text, claim_ids: [] });
  await db.query(
    "insert into meeting_kits (workspace_id, meeting_id, stage, kind, company_stage, kit_version, content, partial) values ($1, $2, $3, $3, 'seed', 1, $4::jsonb, false)",
    [o.ws, o.meetingId, o.kitStage ?? "discovery", JSON.stringify({ sections })],
  );
}

/** Scripted model outputs per agent, recording every call (the quarantine sees inputs as data). */
export function scriptedAgents(outputs: Record<string, unknown[]>) {
  const calls: Array<{ agent: string; input: unknown }> = [];
  const queues = Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, [...v]]));
  return {
    calls,
    async call(agent: string, input: unknown) {
      calls.push({ agent, input });
      const q = queues[agent];
      if (!q || q.length === 0) throw new Error(`no scripted output left for ${agent}`);
      return q.shift();
    },
  };
}

/** An in-memory stand-in for the browser's private file storage (OPFS); never part of a backup. */
export function fakePrivateFiles() {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async put(name: string, bytes: Uint8Array) {
      files.set(name, bytes);
    },
    async get(name: string) {
      return files.get(name) ?? null;
    },
    async del(name: string) {
      files.delete(name);
    },
    async list() {
      return [...files.keys()];
    },
  };
}

/** Every text value in every public table, for "this string is stored nowhere" checks. */
export async function tablesContaining(db: Db, needle: string): Promise<string[]> {
  const tables = (await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")).rows.map((r) => r.t);
  const hits: string[] = [];
  for (const t of tables) {
    const r = await db.query<{ n: number }>(`select count(*)::int as n from "${t}" x where x::text ilike $1`, [`%${needle}%`]);
    if (r.rows[0].n > 0) hits.push(t);
  }
  return hits;
}
