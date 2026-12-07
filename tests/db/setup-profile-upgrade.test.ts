// Database rung (BP-04a, D167, DB-102): the setup migration adds workspaces.product_profile and
// memberships.data_notice_ack_at. It upgrades a saved v6 database (the workspace and Owner that
// BP-01a creates, with BP-03d's cost cap) without losing data; the backfill leaves both null,
// which means "not done", so an existing workspace resumes setup at the data-use notice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";
import { createSetupRegistry, registerSetupSteps } from "../../src/lib/setup/registry";
import { openDatabase } from "../../src/lib/db/open";

const SETUP = MIGRATIONS.find((m) => m.name.endsWith("_setup_profile"));

test("the setup migration exists, is forward-only after BP-03d's v6, and has a stable name", () => {
  assert.ok(SETUP, "a migration named NNNN_setup_profile exists");
  assert.ok(SETUP!.version > 6, `version ${SETUP!.version} comes after v6`);
});

test("v6 -> latest: the BP-01a workspace and Owner survive, both new columns are null (not done)", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS.filter((m) => m.version <= 6));
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    await c.query("insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active')", [ws]);
    await c.query("update workspaces set cost_cap_usd = 5 where id = $1", [ws]);

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(SETUP!.version), `applied ${JSON.stringify(r.applied)}`);

    const w = await c.query<{ name: string; cap: string; p: unknown }>("select name, cost_cap_usd as cap, product_profile as p from workspaces");
    assert.equal(w.rows.length, 1);
    assert.equal(w.rows[0].name, "Fixture Co");
    assert.equal(Number(w.rows[0].cap), 5);
    assert.equal(w.rows[0].p, null);
    const m = await c.query<{ at: string | null; role: string }>("select data_notice_ack_at::text as at, role from memberships");
    assert.deepEqual(m.rows, [{ at: null, role: "owner" }]);
    const col = await c.query<{ t: string }>(
      "select data_type as t from information_schema.columns where table_name = 'memberships' and column_name = 'data_notice_ack_at'",
    );
    assert.equal(col.rows[0].t, "timestamp with time zone");

    // The app boots on the upgraded database and setup resumes at the notice.
    const db = await openDatabase(c);
    const reg = createSetupRegistry();
    registerSetupSteps(reg, db);
    assert.equal((await reg.resumeAt({ ws }))?.id, "notice");
    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});

test("product_profile constraints: an object, offering kind product or services, a confirmed profile has its three answers", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS);
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('W') returning id")).rows[0].id;
    const set = (p: unknown) => c.query("update workspaces set product_profile = $2::jsonb where id = $1", [ws, JSON.stringify(p)]);
    const good = { product: "Docs search", customer: "Support teams", value: "Faster answers", offering_kind: "product", source: { kind: "text", text: "We sell docs search." }, confirmed_at: null };
    await set(good);
    await set({ ...good, offering_kind: "services", confirmed_at: "2026-12-07T15:00:00Z" });
    await assert.rejects(set("just a string"));
    await assert.rejects(set([good]));
    await assert.rejects(set({ ...good, offering_kind: "agency" }));
    await assert.rejects(set({ ...good, offering_kind: null }));
    await assert.rejects(set({ ...good, product: "  ", confirmed_at: "2026-12-07T15:00:00Z" }));
    await assert.rejects(set({ ...good, customer: "", confirmed_at: "2026-12-07T15:00:00Z" }));
    await assert.rejects(set({ ...good, value: null, confirmed_at: "2026-12-07T15:00:00Z" }));
    await assert.rejects(set({ ...good, source: { kind: "url", url: "https://www.linkedin.com/company/acme" } }));
    // A draft may still be missing an answer: the founder fills it in before confirming.
    await set({ ...good, customer: "", confirmed_at: null });
  } finally {
    await c.close();
  }
});
