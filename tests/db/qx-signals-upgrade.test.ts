// Database rung (BP-03c, DB-102, D161): the append-only migration that adds sources.signal,
// sources.injection_suspected and evidence_claims.field upgrades a saved BP-03b database (sources
// and evidence rows in it) without losing data; old rows read signal null, not suspected, no field.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

const mine = () => {
  const m = MIGRATIONS.find((x) => x.name.endsWith("_qx_signals"));
  assert.ok(m, "the BP-03c migration (name ending _qx_signals) exists");
  return m;
};

test("BP-03b database -> latest: sources and claims survive, new columns get safe defaults", async () => {
  const c = await rawClient();
  try {
    const v = mine().version;
    await runMigrations(c, MIGRATIONS.filter((m) => m.version < v));
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    const src = (
      await c.query<{ id: string }>(
        `insert into sources (workspace_id, url, host, kind, provenance, outcome, media_type, snapshot_text, content_hash, fetched_at)
         values ($1, 'https://acme.example/news', 'acme.example', 'web_page', 'search', 'ok', 'text/plain',
                 'Acme will open a new engineering office in Berlin next spring.', 'sha256-x', '2026-12-06T11:59:58Z') returning id`,
        [ws],
      )
    ).rows[0].id;
    await c.query(
      `insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred)
       values ($1, 'acme.example', 'Acme is opening a Berlin office.', 'Acme will open a new engineering office in Berlin next spring', $2, 'stated')`,
      [ws, src],
    );

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(v), `applied ${JSON.stringify(r.applied)}`);

    const s = await c.query<{ signal: string | null; injection_suspected: boolean; snapshot_text: string }>("select signal, injection_suspected, snapshot_text from sources");
    assert.deepEqual(s.rows, [{ signal: null, injection_suspected: false, snapshot_text: "Acme will open a new engineering office in Berlin next spring." }]);
    const e = await c.query<{ field: string | null; quote: string }>("select field, quote from evidence_claims");
    assert.deepEqual(e.rows, [{ field: null, quote: "Acme will open a new engineering office in Berlin next spring" }]);
    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});

test("sources.signal takes only the six signal kinds (D161), and the flag is never null", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS);
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('W') returning id")).rows[0].id;
    const ins = (signal: string | null, flag: boolean | null = false) =>
      c.query(
        `insert into sources (workspace_id, url, host, kind, provenance, outcome, outcome_reason, fetched_at, signal, injection_suspected)
         values ($1, 'https://acme.example/x', 'acme.example', 'web_page', 'search', 'not_found', 'gone', '2026-12-06T11:59:58Z', $2, $3)`,
        [ws, signal, flag],
      );
    for (const ok of ["news", "hiring", "funding", "launch", "docs", "github", null]) await ins(ok);
    await assert.rejects(ins("rumour"));
    await assert.rejects(ins("linkedin"));
    await assert.rejects(ins("news", null));
  } finally {
    await c.close();
  }
});
