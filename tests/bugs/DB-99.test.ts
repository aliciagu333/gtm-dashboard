// DB-99: tenant FKs are ON DELETE RESTRICT, so a workspace delete cannot cascade away history.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-99 FK on delete restrict", () => {
  it("refuses to delete a workspace that still has memberships", async () => {
    db = await openMemoryDb(); // seeds one workspace + its owner membership
    await expect(db.raw.query("delete from workspaces")).rejects.toThrow();
    const n = await db.query<{ n: number }>("select count(*)::int as n from workspaces");
    expect(n.rows[0].n).toBe(1);
  });
});
