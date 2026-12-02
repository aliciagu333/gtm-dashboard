// DB-109: migrations run once, forward-only; editing an applied migration is refused.
import { describe, it, expect, afterEach } from "vitest";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import type { Migration } from "../../src/lib/db/migrations";
import type { PgliteClient } from "../../src/lib/db/client";

let client: PgliteClient | null = null;
afterEach(async () => { await client?.close(); client = null; });

const m1: Migration = { version: 1, name: "0001_init", sql: "create table box(id int primary key);" };

describe("DB-109 run-once, forward-only migrations", () => {
  it("applies each migration once and is a no-op on a second run", async () => {
    client = await rawClient();
    const first = await runMigrations(client, [m1]);
    expect(first.applied).toEqual([1]);
    const second = await runMigrations(client, [m1]);
    expect(second.applied).toEqual([]);
    expect(second.readOnly).toBe(false);
  });

  it("refuses a migration whose contents changed after being applied", async () => {
    client = await rawClient();
    await runMigrations(client, [m1]);
    const edited: Migration = { version: 1, name: "0001_init", sql: m1.sql + " -- edited after apply" };
    await expect(runMigrations(client, [edited])).rejects.toThrow();
  });
});
