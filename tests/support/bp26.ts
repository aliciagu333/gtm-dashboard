// BP-26 test support (tests-ahead draft): seeds and seams for the sending and reply extras.
// Rows use DATA_MODEL §3 names (accounts, people, sequences, sequence_steps, message_bodies,
// replies, reply_drafts, meetings, sources, evidence_claims, tasks, track_items; D590). Tables
// from earlier prompts (BP-03b sources/claims, BP-03e mail tables, BP-05a accounts/people, BP-07
// sequences, BP-09 approvals, BP-12b people.time_zone (D461), BP-15 replies/reply_drafts, BP-16/17
// meetings, BP-25 accounts.top_priority_reason) are not on main yet. When an earlier prompt named
// a column differently, fix it HERE (one file) and record it in D595; never change an assertion to
// fit the code (D140, D145).
//
// Fixture rows that a state-machine trigger would refuse (an account already `lost`, a step
// already `sent`) are written with triggers off (`session_replication_role = replica`, the
// tests-ahead/bp-05b precedent): state setup only, never product code.
//
// Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).
import type { Db } from "./db";

/** Monday 2026-12-07, 09:00 in Los Angeles. */
export const T0 = Date.parse("2026-12-07T17:00:00.000Z");
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const FOUNDER = "founder@example.com";
export const FOUNDER_ZONE = "America/Los_Angeles";
/** SQL for a millisecond instant passed as a parameter (no `new Date()` in tests, CC-25). */
export const TS = (n: number) => `to_timestamp($${n}::double precision / 1000)`;

export const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
let k = 0;
export const idem = (s: string) => `${s}:bp26:${++k}`;

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return (await db.query(sql, params)).rows.length;
}

export async function auditCount(db: Db, actionLike: string): Promise<number> {
  return count(db, "select 1 from audit_log where action like $1", [actionLike]);
}

/** State setup a trigger would refuse (never product code). */
export async function asFixture<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  await db.query("set session_replication_role = replica");
  try {
    return await fn();
  } finally {
    await db.query("set session_replication_role = origin");
  }
}

const one = async (db: Db, sql: string, params: unknown[]) => (await db.query<{ id: string }>(sql, params)).rows[0].id;

export interface PersonSeed {
  name?: string;
  email?: string;
  region?: "us" | "eu" | "uk" | "ca" | "other" | "unknown";
  /** people.time_zone (BP-12b, D461): the zone the founder confirmed; null = unknown; omitted = not written. */
  timeZone?: string | null;
}

export interface World {
  ws: string;
  accountId: string;
  domain: string;
  people: Array<{ id: string; email: string; name: string }>;
}

/** One account (status as given, written as a fixture) with its people. */
export async function seedAccount(
  db: Db,
  o: { name?: string; domain?: string; status?: string; people?: PersonSeed[] } = {},
): Promise<World> {
  const ws = await wsOf(db);
  const domain = o.domain ?? "brightwell.example.com";
  const accountId = await asFixture(db, () =>
    one(db, "insert into accounts (workspace_id, domain_norm, name, status) values ($1, $2, $3, $4) returning id", [ws, domain, o.name ?? "Brightwell Freight", o.status ?? "in_sequence"]),
  );
  const people: World["people"] = [];
  for (const [i, p] of (o.people?.length ? o.people : [{}]).entries()) {
    const name = p.name ?? (i === 0 ? "Dana Reyes" : `Person ${i + 1}`);
    const email = (p.email ?? (i === 0 ? `dana@${domain}` : `person${i + 1}@${domain}`)).toLowerCase();
    const cols = ["workspace_id", "account_id", "name", "title", "email", "email_status", "region"];
    const vals: unknown[] = [ws, accountId, name, "Head of Support", email, "valid", p.region ?? "us"];
    if (p.timeZone !== undefined) {
      cols.push("time_zone");
      vals.push(p.timeZone);
    }
    const id = await one(db, `insert into people (${cols.join(", ")}) values (${cols.map((_, j) => `$${j + 1}`).join(", ")}) returning id`, vals);
    people.push({ id, email, name });
  }
  return { ws, accountId, domain, people };
}

// D599: the steps carry the GC-F1 footer and the workspace has its legal identity, so a blocked
// step can be approved again (the footer guard checks it on the way back through ready).
const LEGAL = { entity: "Avery Labs Inc.", address: "1 Market St, San Francisco, CA 94105", privacy: "https://example.com/privacy" };
const FOOTER = `${LEGAL.entity}, ${LEGAL.address}. Privacy: ${LEGAL.privacy}. Reply "unsubscribe" to opt out.`;

/** A live sequence for the account's first person with one step per status. */
export async function seedSteps(db: Db, w: World, statuses: string[], personIndex = 0): Promise<string[]> {
  if ((await db.query("select 1 from legal_identity where workspace_id = $1", [w.ws])).rows.length === 0) {
    await db.query("insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months) values ($1, $2, $3, $4, 12)", [w.ws, LEGAL.entity, LEGAL.address, LEGAL.privacy]);
  }
  const existing = await db.query<{ id: string }>("select id from sequences where account_id = $1 limit 1", [w.accountId]);
  const seqId = existing.rows[0]?.id ?? (await one(db, "insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [w.ws, w.accountId]));
  const ids: string[] = [];
  for (const [i, status] of statuses.entries()) {
    const id = await asFixture(db, () =>
      one(
        db,
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, 'email', $6, $7) returning id",
        [w.ws, seqId, w.people[personIndex].id, i + 1, i * 4, status, idem("step")],
      ),
    );
    await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'Support onboarding', $3, 'agent')", [w.ws, id, `Hi Dana,\n\nOne question.\n\nAvery\n\n${FOOTER}`]);
    ids.push(id);
  }
  // Written as a draft so the bodies above do not raise its version (GC-A2 trigger), then marked
  // approved (D599: the tests-ahead 'live' status is not a sequences status).
  await asFixture(db, () => db.query("update sequences set status = 'approved' where id = $1 and status = 'draft'", [seqId]));
  return ids;
}

export async function stepStatuses(db: Db, personId: string): Promise<string[]> {
  return (await db.query<{ status: string }>("select status from sequence_steps where person_id = $1 order by step_no", [personId])).rows.map((r) => r.status);
}

export type Intent = "meeting_request" | "interested" | "question_objection" | "referral" | "wrong_person" | "not_now" | "not_interested" | "unsubscribe" | "out_of_office" | "unsure";

/** A captured, triaged reply (BP-03e capture + BP-15 triage) with its untrusted body. */
export async function seedReply(
  db: Db,
  w: World,
  r: { text: string; intent: Intent; receivedAtMs?: number; personIndex?: number; subject?: string; auto?: boolean },
): Promise<string> {
  const person = w.people[r.personIndex ?? 0];
  // Inserted with triggers ON: BP-15's replies trigger (block / cancel the account's unsent steps) is
  // part of what the OOO and GC-C2 tests re-check.
  const id = await (async () =>
    one(
      db,
      `insert into replies (workspace_id, person_id, account_id, from_address, received_at, folder, is_auto_reply, source, intent, intent_by, status, provider_message_id, thread_id)
       values ($1, $2, $3, $4, ${TS(5)}, 'inbox', $6, 'gmail_check', $7, 'code', 'captured', $8, $9) returning id`,
      // D599: the provider message and thread ids are required (BP-03e, CC-10); the fixture names them.
      [w.ws, person.id, w.accountId, person.email, r.receivedAtMs ?? T0, r.auto ?? false, r.intent, `<${idem("msg")}@mail.example.com>`, idem("thread")],
    ))();
  await db.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, $3, $4)", [id, w.ws, r.subject ?? "Re: Support onboarding", r.text]);
  return id;
}

/**
 * A new DATED signal on the account (BP-03b sources.signal + published_at, cited by a claim whose
 * subject is the account's domain). `publishedAtMs` is the signal's own date, not when we saw it.
 */
export async function seedSignal(db: Db, w: World, o: { kind?: "news" | "hiring" | "funding" | "launch"; publishedAtMs: number; seenAtMs?: number }): Promise<string> {
  const url = `https://${w.domain}/news/${idem("sig").replace(/[^a-z0-9]/gi, "")}`;
  const sourceId = await one(
    db,
    `insert into sources (workspace_id, url, publisher, kind, host, provenance, outcome, snapshot_text, content_hash, signal, published_at, fetched_at)
     values ($1, $2, 'Brightwell', 'web_page', $3, 'search', 'ok', 'Brightwell raises a Series A', $4, $5, ${TS(6)}, ${TS(7)}) returning id`,
    [w.ws, url, w.domain, `h-${url}`, o.kind ?? "funding", o.publishedAtMs, o.seenAtMs ?? o.publishedAtMs],
  );
  await db.query(
    // D599: a found excerpt carries its offsets and check time (evidence_claims check, GC-F4).
    "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at) values ($1, $2, 'Raised a Series A', 'Brightwell raises a Series A', $3, 'stated', true, 0, 28, now())",
    [w.ws, w.domain, sourceId],
  );
  return sourceId;
}

/** Suppress an address through BP-11's suppress() (CT-1 suppression-write). */
export async function suppress(db: Db, ws: string, email: string): Promise<void> {
  // BP-11's module is not on main yet: a path tsc does not follow (D596).
  const mod = "../../src/lib/suppression/" + "suppress";
  const { createSuppressor } = (await import(/* @vite-ignore */ mod)) as { createSuppressor: (db: Db) => { suppress(ws: string, t: { email: string }, reason: string): Promise<void> } };
  await createSuppressor(db).suppress(ws, { email }, "reply_opt_out");
}

/** When the account was lost (or its sequence ended): an account_status_history row at `atMs`.
 * D599: the history table's time column is `at` (BP-05a), not created_at. */
export async function seedLostAt(db: Db, w: World, atMs: number, to: "lost" | "ended" = "lost"): Promise<void> {
  await asFixture(db, async () => {
    if (to === "lost") {
      await db.query("update accounts set status = 'lost' where id = $1", [w.accountId]);
      await db.query(`insert into account_status_history (workspace_id, account_id, "from", "to", reason, at) values ($1, $2, 'opportunity', 'lost', 'closed lost: timing', ${TS(3)})`, [w.ws, w.accountId, atMs]);
    } else {
      // A finished sequence: every step sent, the sequence ended, the account still in_sequence.
      await db.query("update sequences set status = 'ended' where account_id = $1", [w.accountId]);
      await db.query(`update sequence_steps set status = 'sent', sent_at = ${TS(2)} where sequence_id in (select id from sequences where account_id = $1)`, [w.accountId, atMs]);
    }
  });
}

/** A meeting with the account's first person (BP-16 meetings; status booked / no_show). */
export async function seedMeeting(db: Db, w: World, o: { startsAtMs: number; status?: "booked" | "no_show" }): Promise<string> {
  return asFixture(db, () =>
    one(
      db,
      `insert into meetings (workspace_id, account_id, person_id, starts_at, booking_source, external_id, status) values ($1, $2, $3, ${TS(4)}, 'manual', $5, $6) returning id`,
      [w.ws, w.accountId, w.people[0].id, o.startsAtMs, idem("mtg"), o.status ?? "booked"],
    ),
  );
}

/** A meeting-request reply with its suggested draft (BP-15 reply_drafts + message_bodies), optionally approved. */
export async function seedMeetingRequestDraft(db: Db, w: World, o: { approved?: boolean } = {}): Promise<{ replyId: string; draftId: string }> {
  const replyId = await seedReply(db, w, { text: "This is timely. Can we talk next week?", intent: "meeting_request" });
  const draftId = await one(db, "insert into reply_drafts (workspace_id, reply_id, status) values ($1, $2, 'draft') returning id", [w.ws, replyId]);
  await db.query("insert into message_bodies (workspace_id, reply_draft_id, subject, body, author) values ($1, $2, 'Re: Support onboarding', $3, 'agent')", [
    w.ws,
    draftId,
    "Hi Dana,\n\nHappy to talk. Would either of these work?\n\nAvery",
  ]);
  if (o.approved) {
    // D599: an approval row is written only after the Owner gate (GC-A6), as the approval functions do.
    await db.query("begin");
    try {
      await db.query("select approval_gate($1::uuid, 'user', 'click', true, 'owner')", [w.ws]);
      await db.query("insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash, rule_version) values ($1, 'reply', $2, 1, 'single', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'bp09-v1')", [w.ws, draftId]);
      await db.query("commit");
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  return { replyId, draftId };
}

export async function draftBody(db: Db, draftId: string): Promise<string> {
  return (await db.query<{ body: string }>("select body from message_bodies where reply_draft_id = $1 order by created_at desc limit 1", [draftId])).rows[0].body;
}

export async function liveApprovals(db: Db, draftId: string): Promise<number> {
  return count(db, "select 1 from approvals where subject_type = 'reply' and subject_id = $1 and undone_at is null", [draftId]);
}

export interface TaskRow {
  id: string;
  kind: string;
  account_id: string | null;
  person_id: string | null;
  due_at_ms: number;
  status: string;
  source_ref: string;
}

export async function tasks(db: Db, kind?: string): Promise<TaskRow[]> {
  const r = await db.query<TaskRow>(
    `select id, kind, account_id, person_id, (extract(epoch from due_at) * 1000)::float8 as due_at_ms, status, source_ref from tasks ${kind ? "where kind = $1" : ""} order by created_at`,
    kind ? [kind] : [],
  );
  return r.rows.map((t) => ({ ...t, due_at_ms: Number(t.due_at_ms) }));
}

/**
 * The draft a task offers for approval (no-show slots, D595: tasks.draft_id → reply_drafts, whose
 * body is in message_bodies). Null when the task has no draft.
 */
export async function draftForTask(db: Db, taskId: string): Promise<{ draftId: string; body: string; approvals: number } | null> {
  const r = await db.query<{ draft_id: string | null }>("select draft_id from tasks where id = $1", [taskId]);
  const draftId = r.rows[0]?.draft_id;
  if (!draftId) return null;
  return { draftId, body: await draftBody(db, draftId), approvals: await liveApprovals(db, draftId) };
}

/** Every text value in every user table, joined: a token must never appear here (memory only). */
export async function dumpAllText(db: Db): Promise<string> {
  const tables = await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
  const parts: string[] = [];
  for (const { t } of tables.rows) {
    const rows = await db.query(`select * from "${t}"`);
    parts.push(JSON.stringify(rows.rows));
  }
  return parts.join("\n");
}

// ---------------------------------------------------------------- time helpers (no Date construction)
const WALL = (zone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function wallParts(ms: number, zone: string): { weekday: string; ymd: string; hm: string; hour: number } {
  const p = Object.fromEntries(WALL(zone).formatToParts(ms).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, ymd: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}

/** True when the instant is Mon–Fri 08:00–18:00 in the zone (BP-12b work hours). */
export function inWorkHours(ms: number, zone: string): boolean {
  const w = wallParts(ms, zone);
  return !["Sat", "Sun"].includes(w.weekday) && w.hour >= 8 && w.hour < 18;
}
