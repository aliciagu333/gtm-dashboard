// DB-41: a rolled-back append leaves no gap; the verifier still passes (seq is not a sequence).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { auditAppend, verifyAuditChain } from "../../src/lib/db/audit";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-41 rollback leaves no gap", () => {
  it("does not advance the chain seq when an append's transaction rolls back", async () => {
    db = await openMemoryDb();
    await auditAppend(db.raw, { ws: "g", actorKind: "user", action: "one" }); // seq 1
    await expect(
      db.raw.transaction(async (tx) => {
        await auditAppend(tx, { ws: "g", actorKind: "user", action: "doomed" }); // would be seq 2
        throw new Error("rollback");
      }),
    ).rejects.toThrow();
    await auditAppend(db.raw, { ws: "g", actorKind: "user", action: "two" }); // seq 2, not 3

    const chain = await verifyAuditChain(db.raw, "g");
    expect(chain.valid).toBe(true);
    expect(chain.contiguous).toBe(true);
    expect(chain.count).toBe(2);
    const mx = await db.query<{ mx: number }>("select max(seq)::int as mx from audit_log where ws = 'g'");
    expect(mx.rows[0].mx).toBe(2);
  });
});
