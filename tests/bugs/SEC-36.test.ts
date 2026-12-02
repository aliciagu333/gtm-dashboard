// SEC-36: the audit chain stays linear under many inserts and UPDATE is denied by a trigger.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { auditAppend, verifyAuditChain } from "../../src/lib/db/audit";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("SEC-36 audit chain under load, no UPDATE", () => {
  it("verifies a 50-append linear chain and denies UPDATE on audit_log", async () => {
    db = await openMemoryDb();
    for (let i = 0; i < 50; i++) {
      await auditAppend(db.raw, { ws: "sec", actorKind: "system", action: "e", subject: `n${i}` });
    }
    const chain = await verifyAuditChain(db.raw, "sec");
    expect(chain.valid).toBe(true);
    expect(chain.contiguous).toBe(true);
    expect(chain.count).toBe(50);
    await expect(db.raw.query("update audit_log set row_hash = 'tampered' where ws = 'sec' and seq = 1")).rejects.toThrow();
  });
});
