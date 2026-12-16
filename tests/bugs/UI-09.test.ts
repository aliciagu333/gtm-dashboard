// UI-09 (re-test at BP-09; home BP-32): hiding the button is not a security boundary. A job, an
// agent or a non-Owner calling the approve functions directly gets forbidden, 0 rows change, and
// an audit row records the denial. The approvals trigger rejects any insert made outside them.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, jobCtx, agentCtx, seedSequence, seedEligible, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { openBulkSummary } from "@/lib/approval/bulk";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-09 every approval path checks the Owner inside the function", () => {
  it("job, agent and member calls are refused, change nothing and are audited", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    for (const ctx of [jobCtx(s.ws), agentCtx(s.ws), approverCtx(s.ws, { role: "member" })]) {
      const r = await approveSequence(db, ctx, { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(await count(db, "select * from approvals")).toBe(0);
    expect(await count(db, "select * from sequence_steps where status = 'approved'")).toBe(0);
    expect(await count(db, "select * from audit_log where action like 'approval.%denied%'")).toBe(3);
  });

  it("bulk is refused to a job before any batch is drafted", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "u09a.example.com" });
    await seedEligible(db, { domain: "u09b.example.com" });
    expect((await openBulkSummary(db, jobCtx(a.ws), { nowMs: T0 })).ok).toBe(false);
    expect(await count(db, "select * from bulk_batches")).toBe(0);
  });
});
