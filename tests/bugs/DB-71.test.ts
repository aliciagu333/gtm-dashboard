// DB-71: an enum ADD VALUE runs in its own transaction; the value is used in the next migration.
import { describe, it, expect, afterEach } from "vitest";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import type { Migration } from "../../src/lib/db/migrations";
import type { PgliteClient } from "../../src/lib/db/client";

let client: PgliteClient | null = null;
afterEach(async () => { await client?.close(); client = null; });

describe("DB-71 enum add-value isolation", () => {
  it("applies an outside-transaction add then uses the value, and refuses add+use in one transaction", async () => {
    client = await rawClient();
    const createType: Migration = { version: 1, name: "0001_type", sql: "create type color as enum ('red');" };
    const addValue: Migration = { version: 2, name: "0002_add", sql: "alter type color add value 'blue';", outsideTransaction: true };
    const useValue: Migration = { version: 3, name: "0003_use", sql: "create table paint(c color); insert into paint values ('blue');" };
    const ok = await runMigrations(client, [createType, addValue, useValue]);
    expect(ok.applied).toEqual([1, 2, 3]);
    const row = await client.query<{ c: string }>("select c::text as c from paint");
    expect(row.rows[0].c).toBe("blue");

    const sameTxn: Migration = { version: 4, name: "0004_add_use", sql: "alter type color add value 'green'; insert into paint values ('green');" };
    const bad = await runMigrations(client, [createType, addValue, useValue, sameTxn]);
    expect(bad.failed?.version).toBe(4);
  });
});
