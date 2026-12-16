// BP-28 database rung (tests-first, tests-ahead draft): the `proposals` and `config_changelog`
// migrations (D610, DATA_MODEL §3e, D615). Runs under `pnpm test:db` (node --test via tsx;
// relative imports only). agent_configs is BP-04b's; this prompt adds no column to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb, type Db } from "../support/db";
import { insertProposal, seedAgentConfig, wsOf } from "../support/learning";

async function withDb(fn: (db: Db, ws: string) => Promise<void>) {
  const db = await openMemoryDb();
  try {
    await fn(db, await wsOf(db));
  } finally {
    await db.close();
  }
}

test("BP-28 migration: proposals and config_changelog exist with the DATA_MODEL columns", async () => {
  await withDb(async (db) => {
    const cols = async (t: string) =>
      (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    const p = await cols("proposals");
    for (const c of ["bucket", "cycle", "diff", "evidence_refs", "status", "config_key", "from_version", "to_version", "regression_run_id", "decided_by", "decided_at"]) {
      assert.ok(p.includes(c), `proposals.${c}`);
    }
    const l = await cols("config_changelog");
    for (const c of ["version", "config_key", "proposal_id", "lesson_id", "reason", "at"]) assert.ok(l.includes(c), `config_changelog.${c}`);
  });
});

test("proposals.status takes exactly the seven states", async () => {
  await withDb(async (db, ws) => {
    const states = ["proposed", "approved", "declined", "canary", "kept", "rolled_back", "expired"];
    for (const [i, s] of states.entries()) await insertProposal(db, ws, { bucket: "processes", cycle: `2026-W${10 + i}`, status: s, configKey: `k${i}` });
    await assert.rejects(insertProposal(db, ws, { cycle: "2026-W40", status: "queued" }));
    await assert.rejects(insertProposal(db, ws, { cycle: "2026-W41", bucket: "marketing" }));
  });
});

test("one proposal per bucket per cycle (unique (bucket, cycle))", async () => {
  await withDb(async (db, ws) => {
    await insertProposal(db, ws, { bucket: "audits", cycle: "2026-W50" });
    await assert.rejects(insertProposal(db, ws, { bucket: "audits", cycle: "2026-W50", configKey: "query_templates" }));
    await insertProposal(db, ws, { bucket: "audits", cycle: "2026-W51" });
    await insertProposal(db, ws, { bucket: "processes", cycle: "2026-W50" });
  });
});

test("at most one active canary per config_key (D613)", async () => {
  await withDb(async (db, ws) => {
    await insertProposal(db, ws, { bucket: "processes", status: "canary", configKey: "skeletons", toVersion: 2 });
    await assert.rejects(insertProposal(db, ws, { bucket: "audits", status: "canary", configKey: "skeletons", toVersion: 3 }));
    await insertProposal(db, ws, { bucket: "research_methods", status: "canary", configKey: "query_templates", toVersion: 2 });
    const second = await insertProposal(db, ws, { bucket: "audits", status: "proposed", configKey: "skeletons" });
    await assert.rejects(db.query("update proposals set status = 'canary' where id = $1", [second]));
    await db.query("update proposals set status = 'kept' where status = 'canary' and config_key = 'skeletons'");
    await db.query("update proposals set status = 'canary' where id = $1", [second]);
  });
});

test("features and front/back-end proposals are never applied (D612)", async () => {
  await withDb(async (db, ws) => {
    for (const [i, bucket] of ["features", "front_back_end"].entries()) {
      const id = await insertProposal(db, ws, { bucket, cycle: `2026-W5${i}`, configKey: null, fromVersion: null });
      for (const s of ["approved", "canary", "kept", "rolled_back"]) {
        await assert.rejects(db.query("update proposals set status = $2 where id = $1", [id, s]), `${bucket} -> ${s}`);
      }
      await db.query("update proposals set status = 'declined' where id = $1", [id]);
    }
  });
});

test("config_changelog is append-only and names exactly one of a proposal or a lesson (D615)", async () => {
  await withDb(async (db, ws) => {
    await seedAgentConfig(db, ws, { version: 1 });
    const pid = await insertProposal(db, ws, { status: "canary", toVersion: 2 });
    const ins = (proposalId: string | null) =>
      db.query<{ id: string }>(
        "insert into config_changelog (workspace_id, version, config_key, proposal_id, lesson_id, reason) values ($1, 2, 'skeletons', $2, null, 'Shorter first emails') returning id",
        [ws, proposalId],
      );
    const row = (await ins(pid)).rows[0].id;
    await assert.rejects(ins(null));
    await assert.rejects(db.query("update config_changelog set reason = 'edited' where id = $1", [row]));
    await assert.rejects(db.query("delete from config_changelog where id = $1", [row]));
    const n = await db.query<{ n: number }>("select count(*)::int as n from config_changelog");
    assert.equal(Number(n.rows[0].n), 1);
  });
});

test("versioned configs stay immutable rows: a new version is a new agent_configs row (unique per version)", async () => {
  await withDb(async (db, ws) => {
    await seedAgentConfig(db, ws, { stage: "seed", version: 1 });
    await seedAgentConfig(db, ws, { stage: "seed", version: 2 });
    await assert.rejects(seedAgentConfig(db, ws, { stage: "seed", version: 2 }));
  });
});
