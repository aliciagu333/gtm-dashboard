// DB-25: no-delete/no-update enforced by a DB trigger (not only app code).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { auditAppend } from "../../src/lib/db/audit";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-25 append-only enforced by trigger", () => {
  it("rejects DELETE and UPDATE on audit_log even from a direct query", async () => {
    db = await openMemoryDb();
    await auditAppend(db.raw, { ws: "w", actorKind: "user", action: "x" });
    await expect(db.raw.query("delete from audit_log where ws = 'w'")).rejects.toThrow();
    await expect(db.raw.query("update audit_log set action = 'y' where ws = 'w'")).rejects.toThrow();
    const n = await db.query<{ n: number }>("select count(*)::int as n from audit_log where ws = 'w'");
    expect(n.rows[0].n).toBe(1);
  });
});
