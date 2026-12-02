// DB-40: hash-chained audit log does not fork; gapless per-workspace seq.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { auditAppend, verifyAuditChain } from "../../src/lib/db/audit";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-40 audit chain integrity", () => {
  it("keeps a gapless, verifiable per-workspace chain across many appends", async () => {
    db = await openMemoryDb();
    const wss = ["a", "b", "c"];
    for (let i = 0; i < 90; i++) {
      await auditAppend(db.raw, { ws: wss[i % 3], actorKind: "user", action: "append", subject: `s${i}` });
    }
    for (const ws of wss) {
      const chain = await verifyAuditChain(db.raw, ws);
      expect(chain.valid).toBe(true);
      expect(chain.contiguous).toBe(true);
      expect(chain.count).toBe(30);
    }
    // seq is contiguous 1..30 within each workspace (no gaps, no fork).
    const seqs = await db.query<{ ws: string; mn: number; mx: number; n: number }>(
      "select ws, min(seq)::int as mn, max(seq)::int as mx, count(*)::int as n from audit_log where ws in ('a','b','c') group by ws",
    );
    for (const row of seqs.rows) {
      expect(row.mn).toBe(1);
      expect(row.mx).toBe(30);
      expect(row.n).toBe(30);
    }
  });
});
