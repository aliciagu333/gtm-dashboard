// BP-04b tests-first (tests-ahead draft): the stage tables and D168 columns, their constraints,
// and the upgrade fixture + backfill for a workspace created before BP-04b (DB-102).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import type { PgliteClient } from "../../src/lib/db/client";
import { wsId } from "../support/stage";

let db: Db | null = null;
let client: PgliteClient | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
  client = null;
});

async function columns(d: Db, table: string): Promise<string[]> {
  const r = await d.query<{ c: string }>(
    "select column_name as c from information_schema.columns where table_name = $1 order by column_name",
    [table],
  );
  return r.rows.map((x) => x.c);
}

describe("BP-04b migrations: tables and columns (DATA_MODEL §3a/§3b/§3e, D168)", () => {
  it("creates workspace_stage_history, agent_configs, icp_rubrics, icp_criteria, stage_rules and user_settings", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md "Migrations: workspace_stage_history, agent_configs, icp_rubrics, icp_criteria, stage_rules ... user_settings"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Migrations: workspace_stage_history, agent_configs, icp_rubrics, icp_criteria, stage_rules"
    db = await openMemoryDb();
    expect(await columns(db, "workspace_stage_history")).toEqual(expect.arrayContaining(["workspace_id", "stage", "started_at", "ended_at", "changed_by"]));
    expect(await columns(db, "agent_configs")).toEqual(
      expect.arrayContaining(["workspace_id", "stage", "version", "rubric_id", "budgets", "sequence_template", "decision_rules"]),
    );
    expect(await columns(db, "icp_rubrics")).toEqual(expect.arrayContaining(["workspace_id", "stage"]));
    expect(await columns(db, "icp_criteria")).toEqual(expect.arrayContaining(["rubric_id", "position", "label", "required", "freshness_days"]));
    expect(await columns(db, "stage_rules")).toEqual(expect.arrayContaining(["workspace_id", "stage", "key", "value", "is_judgment"]));
    expect(await columns(db, "user_settings")).toEqual(
      expect.arrayContaining(["membership_id", "li_notice_accepted_at", "li_daily_cap", "key_remaps", "plain_language"]),
    );
    expect(await columns(db, "workspaces")).toEqual(expect.arrayContaining(["current_stage", "sales_cycle", "weekly_goal"]));
    expect(await columns(db, "memberships")).toEqual(expect.arrayContaining(["time_budget_min", "agent_card_seen_at"]));
  });

  it("user_settings defaults: li_daily_cap 15, plain_language off; one row per membership", async () => {
    // ref: docs/spec/DATA_MODEL.md §3a user_settings "li_daily_cap (default 15)"; D168 "one row per membership in v1"
    // @spec: docs/spec/DATA_MODEL.md "one row per membership in v1"
    db = await openMemoryDb();
    const r = await db.query<{ cap: number; plain: boolean; n: number }>(
      "select u.li_daily_cap as cap, u.plain_language as plain, (select count(*)::int from user_settings) as n from user_settings u join memberships m on m.id = u.membership_id",
    );
    expect(r.rows).toEqual([{ cap: 15, plain: false, n: 1 }]);
  });
});

describe("BP-04b constraints", () => {
  const ws = async (d: Db) => wsId(d);

  it("workspace_stage_history allows only one open row per workspace", async () => {
    // ref: docs/spec/DATA_MODEL.md §3a "partial unique: one open row"
    // @spec: docs/spec/DATA_MODEL.md "partial unique: one open row"
    db = await openMemoryDb();
    const w = await ws(db);
    await db.raw.query("insert into workspace_stage_history (workspace_id, stage, started_at) values ($1, 'seed', '2026-12-01T00:00:00Z')", [w]);
    await expect(
      db.raw.query("insert into workspace_stage_history (workspace_id, stage, started_at) values ($1, 'pre_seed', '2026-12-02T00:00:00Z')", [w]),
    ).rejects.toThrow();
  });

  it("agent_configs is unique on (workspace_id, stage, version)", async () => {
    // ref: docs/spec/DATA_MODEL.md §3b "C: unique (workspace_id, stage, version)"
    // @spec: docs/spec/DATA_MODEL.md "C: unique (workspace_id, stage, version)"
    db = await openMemoryDb();
    const w = await ws(db);
    const rub = await db.raw.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, 'seed') returning id", [w]);
    const ins = "insert into agent_configs (workspace_id, stage, version, rubric_id) values ($1, 'seed', 1, $2)";
    await db.raw.query(ins, [w, rub.rows[0].id]);
    await expect(db.raw.query(ins, [w, rub.rows[0].id])).rejects.toThrow();
  });

  it("icp_criteria position is 1–10 and unique per rubric; freshness window is positive", async () => {
    // ref: docs/spec/DATA_MODEL.md §3b "C: position 1–10, unique per rubric"
    // @spec: docs/spec/DATA_MODEL.md "C: position 1–10, unique per rubric"
    db = await openMemoryDb();
    const w = await ws(db);
    const rub = (await db.raw.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, 'seed') returning id", [w])).rows[0].id;
    const ins = "insert into icp_criteria (workspace_id, rubric_id, position, label, required, freshness_days) values ($1, $2, $3, 'x', false, $4)";
    await db.raw.query(ins, [w, rub, 1, 90]);
    await expect(db.raw.query(ins, [w, rub, 1, 90])).rejects.toThrow();
    await expect(db.raw.query(ins, [w, rub, 0, 90])).rejects.toThrow();
    await expect(db.raw.query(ins, [w, rub, 11, 90])).rejects.toThrow();
    await expect(db.raw.query(ins, [w, rub, 2, 0])).rejects.toThrow();
  });

  it("stage enum, sales cycle, minutes, weekly goal and LinkedIn cap only take their allowed values", async () => {
    // ref: DATA_MODEL §2 company_stage; §3a user_settings "C: li_daily_cap 0–30"; prompts/BP-04b steps 3 and 5
    // @spec: docs/spec/DATA_MODEL.md "C: li_daily_cap 0–30"
    db = await openMemoryDb();
    const w = await ws(db);
    // The columns exist and take a valid value first, so a refusal below is the constraint, not a missing column.
    await db.raw.query("update workspaces set current_stage = 'seed', sales_cycle = '1_3m', weekly_goal = 3 where id = $1", [w]);
    await db.raw.query("update memberships set time_budget_min = 20 where workspace_id = $1", [w]);
    await db.raw.query("update user_settings set li_daily_cap = 30");
    await expect(db.raw.query("update workspaces set current_stage = 'series_b' where id = $1", [w])).rejects.toThrow();
    await expect(db.raw.query("update workspaces set sales_cycle = '2_weeks' where id = $1", [w])).rejects.toThrow();
    await expect(db.raw.query("update workspaces set weekly_goal = 0 where id = $1", [w])).rejects.toThrow();
    await expect(db.raw.query("update workspaces set weekly_goal = 11 where id = $1", [w])).rejects.toThrow();
    await expect(db.raw.query("update memberships set time_budget_min = 15 where workspace_id = $1", [w])).rejects.toThrow();
    await expect(db.raw.query("update user_settings set li_daily_cap = 31")).rejects.toThrow();
    await expect(db.raw.query("update user_settings set li_daily_cap = -1")).rejects.toThrow();
  });

  it("no stage table has a score, confidence or probability column", async () => {
    // ref: docs/spec/DATA_MODEL.md §1 "No scores"
    // @spec: docs/spec/DATA_MODEL.md "No scores"
    db = await openMemoryDb();
    for (const t of ["workspace_stage_history", "agent_configs", "icp_rubrics", "icp_criteria", "stage_rules", "user_settings"]) {
      const cols = await columns(db, t);
      expect({ t, exists: cols.length > 0 }).toEqual({ t, exists: true });
      for (const c of cols) expect(c).not.toMatch(/score|confidence|probability/);
    }
  });
});

describe("BP-04b upgrade fixture and backfill (DB-102)", () => {
  it("a workspace created before BP-04b upgrades with no stage, a user_settings row, and setup left to finish", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md "Backfill per DB-102: an existing workspace without a stage shows 'Finish setup' and a blocker, never a default stage"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Finish setup"
    const first = MIGRATIONS.find((m) => /create table (if not exists )?workspace_stage_history/i.exec(m.sql) !== null);
    expect(first, "BP-04b's migration creates workspace_stage_history").toBeDefined();
    client = await rawClient();
    const before = MIGRATIONS.filter((m) => m.version < first!.version);
    await runMigrations(client, before);
    const w = await client.query<{ id: string }>("insert into workspaces (name) values ('Old workspace') returning id");
    await client.query("insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active')", [w.rows[0].id]);

    const r = await runMigrations(client, MIGRATIONS);
    expect(r.failed).toBeUndefined();
    expect(r.readOnly).toBe(false);
    const ws = await client.query<{ s: unknown; c: unknown; g: unknown }>("select current_stage as s, sales_cycle as c, weekly_goal as g from workspaces");
    expect(ws.rows).toEqual([{ s: null, c: null, g: null }]);
    const us = await client.query<{ n: number }>("select count(*)::int as n from user_settings");
    expect(us.rows[0].n).toBe(1);
    const cfg = await client.query<{ n: number }>("select count(*)::int as n from agent_configs");
    expect(cfg.rows[0].n).toBe(0);
  });
});
