// DB-46 (BP-09): bulk approve with 1 ineligible row in 50 returns the explicit list: 49 approved
// and the one named; Undo by batch_id reverts exactly those 49.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedEligible, count } from "../support/approval";
import { openBulkSummary, confirmBulk, undoBulk } from "@/lib/approval/bulk";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-46 bulk approve is explicit per account", () => {
  it("50 in the summary, one loses its email before confirm: 49 approved, 1 named; undo reverts the 49", async () => {
    db = await openMemoryDb();
    const all = [];
    for (let i = 0; i < 50; i++) all.push(await seedEligible(db, { domain: `bulk${i}.example.com`, steps: 2 }));
    const ws = all[0].ws;
    const sum = await openBulkSummary(db, approverCtx(ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible).toHaveLength(50);
    await db.query("update people set email_status = 'invalid' where id = $1", [all[17].personId]);
    const r = await confirmBulk(db, approverCtx(ws), { batchId: sum.data!.batchId, nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.approved).toHaveLength(49);
    expect(r.data!.excluded.map((e) => e.company)).toEqual(["bulk17.example.com"]);
    expect(await count(db, "select * from approvals where subject_id = $1", [all[17].sequenceId])).toBe(0);
    expect((await undoBulk(db, approverCtx(ws), { batchId: sum.data!.batchId, nowMs: T0 })).ok).toBe(true);
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(0);
    expect(await count(db, "select * from accounts where status = 'approved'")).toBe(0);
  }, 60_000);
});
