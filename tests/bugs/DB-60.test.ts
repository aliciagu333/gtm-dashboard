// DB-60: every instant is timestamptz; no `timestamp without time zone` columns.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-60 timestamptz only", () => {
  it("has no timestamp-without-time-zone columns, and flags a planted one", async () => {
    db = await openMemoryDb();
    const clean = await schemaSecurityCheck(db.raw);
    expect(clean.withoutTz).toEqual([]);

    await db.raw.exec("alter table settings_local add column naive_at timestamp");
    const planted = await schemaSecurityCheck(db.raw);
    expect(planted.withoutTz.some((c) => c.column === "naive_at")).toBe(true);
    expect(planted.ok).toBe(false);
  });
});
