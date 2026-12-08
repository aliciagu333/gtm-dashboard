// BP-27 database rung (tests-first, tests-ahead draft): the four D600 tables with their constraints,
// meeting_kits.stage on the nine MEETING_KIT_SPEC keys (D601), and the upgrade fixture (BP-01a,
// DB-102). Runs under tsx with no "@/" alias: every import is relative.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import { KIT_KEYS, T0, iso, wsOf, seedAccount, seedMeeting, seedKitRow, seedDeal } from "../support/kit-extras-sql";

const cols = async (db: Db, t: string) =>
  (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);

async function aRun(db: Db, ws: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    "insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, request_id, status) values ($1, 'ask_kit', 't', 'claude-haiku-5-5', 'v1', 'req', 'ok') returning id",
    [ws],
  );
  return r.rows[0].id;
}

test("the four BP-27 tables exist with the DATA_MODEL columns, and none holds a score", async () => {
  const db = await openMemoryDb();
  try {
    const want: Record<string, string[]> = {
      objections: ["workspace_id", "account_id", "deal_id", "text", "source", "confirmed_at"],
      winloss_records: ["workspace_id", "deal_id", "status", "answers", "due_at", "answered_at"],
      kit_questions: ["workspace_id", "kit_id", "question", "answer", "claim_ids", "unanswerable", "run_id"],
      stage_pattern_flags: ["workspace_id", "pattern", "deal_ids", "status"],
    };
    for (const [t, cs] of Object.entries(want)) {
      const have = await cols(db, t);
      for (const c of cs) assert.ok(have.includes(c), `${t}.${c}`);
      for (const c of have) assert.doesNotMatch(c, /score|confidence|probability/, `${t}.${c} (DATA_MODEL §1 no scores)`);
    }
  } finally {
    await db.close();
  }
});

test("meeting_kits.stage takes exactly the nine kit keys (D601); deals.stage keeps its six", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acct = await seedAccount(db, ws, "keys.example.com", "meeting");
    const m = await seedMeeting(db, ws, acct);
    for (const k of KIT_KEYS) await seedKitRow(db, ws, m, k);
    await assert.rejects(seedKitRow(db, ws, m, "qualified" as never));
    await assert.rejects(seedDeal(db, ws, acct, { stage: "technical_security" }));
  } finally {
    await db.close();
  }
});

test("winloss_records: status pending / answered / confirmed / skipped only; one record per deal", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acct = await seedAccount(db, ws, "wl.example.com", "won");
    const deal = await seedDeal(db, ws, acct, { stage: "won", closedAtMs: T0 });
    const ins = (status: string) =>
      db.query("insert into winloss_records (workspace_id, deal_id, status, answers, due_at) values ($1, $2, $3, '{}'::jsonb, $4)", [ws, deal, status, iso(T0 + 30 * 86_400_000)]);
    await assert.rejects(ins("lost_track"));
    await ins("pending");
    await assert.rejects(ins("pending"), "a second record for the same deal");
  } finally {
    await db.close();
  }
});

test("objections: source is meeting_outcome or winloss", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acct = await seedAccount(db, ws, "obj.example.com", "opportunity");
    const ins = (source: string) =>
      db.query("insert into objections (workspace_id, account_id, text, source, confirmed_at) values ($1, $2, 'Already use a wiki', $3, now())", [ws, acct, source]);
    await ins("meeting_outcome");
    await ins("winloss");
    await assert.rejects(ins("typed_in"));
  } finally {
    await db.close();
  }
});

test("kit_questions: every answer has a claim ref or is marked unanswerable; run_id is required", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acct = await seedAccount(db, ws, "ask.example.com", "opportunity");
    const kit = await seedKitRow(db, ws, await seedMeeting(db, ws, acct), "pilot");
    const run = await aRun(db, ws);
    const ins = (claimIds: string, unanswerable: boolean, runId: string | null) =>
      db.query(
        "insert into kit_questions (workspace_id, kit_id, question, answer, claim_ids, unanswerable, run_id) values ($1, $2, 'Q?', 'A.', $3::uuid[], $4, $5)",
        [ws, kit, claimIds, unanswerable, runId],
      );
    await assert.rejects(ins("{}", false, run), "an answer with no claim ref that is not marked unanswerable");
    await ins("{}", true, run);
    await ins("{00000000-0000-4000-8000-000000000001}", false, run);
    await assert.rejects(ins("{}", true, null), "agent-written rows carry run_id");
  } finally {
    await db.close();
  }
});

test("stage_pattern_flags: status shown / acted / dismissed only", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const ins = (status: string) =>
      db.query("insert into stage_pattern_flags (workspace_id, pattern, deal_ids, status) values ($1, $2::jsonb, '{}'::uuid[], $3)", [ws, JSON.stringify(["discovery", "demo"]), status]);
    for (const s of ["shown", "acted", "dismissed"]) await ins(s);
    await assert.rejects(ins("hidden"));
  } finally {
    await db.close();
  }
});

test("upgrade fixture: a database from before BP-27 upgrades cleanly and keeps its deals", async () => {
  const first = MIGRATIONS.find((m) => /create table (if not exists )?winloss_records\b/i.test(m.sql));
  assert.ok(first, "BP-27's migration creates winloss_records");
  const client = await rawClient();
  try {
    await runMigrations(client, MIGRATIONS.filter((m) => m.version < first!.version));
    const ws = (await client.query<{ id: string }>("select id from workspaces limit 1")).rows[0]?.id
      ?? (await client.query<{ id: string }>("insert into workspaces (name) values ('Old') returning id")).rows[0].id;
    const acct = (await client.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'old.example', 'Old') returning id", [ws])).rows[0].id;
    // A new account starts in universe (DATA_MODEL §4, D606); the old deal is what must survive.
    // A decided deal carries its reason once BP-18's v58 is in the tree (deals_closed_has_reason).
    const hasReason = (await client.query("select 1 from information_schema.columns where table_name = 'deals' and column_name = 'close_reason'")).rows.length > 0;
    await client.query(
      hasReason ? "insert into deals (workspace_id, account_id, stage, close_reason) values ($1, $2, 'won', 'champion')" : "insert into deals (workspace_id, account_id, stage) values ($1, $2, 'won')",
      [ws, acct],
    );
    const r = await runMigrations(client, MIGRATIONS);
    assert.equal(r.failed, undefined);
    assert.equal(r.readOnly, false);
    assert.deepEqual((await client.query<{ stage: string }>("select stage from deals")).rows, [{ stage: "won" }]);
    for (const t of ["objections", "winloss_records", "kit_questions", "stage_pattern_flags"]) {
      const n = (await client.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n;
      assert.equal(n, 0, `${t} starts empty; win/loss records are created at the next open`);
    }
  } finally {
    await client.close();
  }
});
