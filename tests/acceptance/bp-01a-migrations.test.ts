import { describe, it, expect, afterEach } from "vitest";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import type { Migration } from "../../src/lib/db/migrations";
import type { PgliteClient } from "../../src/lib/db/client";

let client: PgliteClient | null = null;
afterEach(async () => {
  await client?.close();
  client = null;
});

const m1: Migration = {
  version: 1,
  name: "0001_box",
  sql: "create table box(id int primary key, v text); insert into box values (1, 'a');",
};
const m2: Migration = {
  version: 2,
  name: "0002_box_tag",
  sql: "alter table box add column tag text; update box set tag = 't';",
};
const m3bad: Migration = {
  version: 3,
  name: "0003_box_bad",
  sql: "alter table box add column tag2 text; insert into box values (1, 'dup');",
};

describe("BP-01a migrations", () => {
  it("upgrades a saved schema to the expected data, and rolls a half-way failure back with the old schema intact", async () => {
    // @spec: prompts/BP-01a-browser-database.md "the previous schema keeps working and data is intact"
    client = await rawClient();
    const r1 = await runMigrations(client, [m1, m2]);
    expect(r1.applied).toEqual([1, 2]);
    expect(r1.readOnly).toBe(false);
    const upgraded = await client.query<{ v: string; tag: string }>("select v, tag from box where id = 1");
    expect(upgraded.rows[0]).toEqual({ v: "a", tag: "t" });

    // A migration that fails half-way rolls back; the previous schema keeps working.
    const r2 = await runMigrations(client, [m1, m2, m3bad]);
    expect(r2.failed?.version).toBe(3);
    const noTag2 = await client.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_name = 'box' and column_name = 'tag2'",
    );
    expect(noTag2.rows[0].n).toBe(0);
    const intact = await client.query<{ n: number }>("select count(*)::int as n from box");
    expect(intact.rows[0].n).toBe(1);
  });

  it("opens read-only when the database schema is newer than the running code", async () => {
    // @spec: prompts/BP-01a-browser-database.md "the app opens read-only and asks to reload"
    client = await rawClient();
    await runMigrations(client, [m1, m2]); // db now at version 2
    const r = await runMigrations(client, [m1]); // code only knows version 1
    expect(r.readOnly).toBe(true);
    expect(r.reason).toBe("schema_newer");
    expect(r.applied).toEqual([]);
  });

  it("adds an enum value in its own transaction and uses it in the next migration", async () => {
    // @spec: prompts/BP-01a-browser-database.md "the add runs in its own transaction and the use in the next"
    client = await rawClient();
    const createType: Migration = { version: 1, name: "0001_type", sql: "create type color as enum ('red');" };
    const addValue: Migration = {
      version: 2,
      name: "0002_add_blue",
      sql: "alter type color add value 'blue';",
      outsideTransaction: true,
    };
    const useValue: Migration = {
      version: 3,
      name: "0003_use_blue",
      sql: "create table paint(c color); insert into paint values ('blue');",
    };
    const ok = await runMigrations(client, [createType, addValue, useValue]);
    expect(ok.applied).toEqual([1, 2, 3]);
    expect(addValue.outsideTransaction).toBe(true);
    const row = await client.query<{ c: string }>("select c::text as c from paint");
    expect(row.rows[0].c).toBe("blue");

    // Proof the isolation matters: adding + using a value of a pre-existing type in ONE
    // transaction fails ("unsafe use of new value"), so the runner must keep them apart.
    const sameTxn: Migration = {
      version: 4,
      name: "0004_add_and_use",
      sql: "alter type color add value 'green'; insert into paint values ('green');",
    };
    const bad = await runMigrations(client, [createType, addValue, useValue, sameTxn]);
    expect(bad.failed?.version).toBe(4);
  });
});
