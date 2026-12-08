// UI-15 (BP-09): double submit or replay creates nothing twice. Client: one approve in flight per
// card. Worker: 5 approvals in a burst make 1 row and 4 already_approved.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { createApproveCard } from "@/lib/approval/card-state";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-15 double submit", () => {
  it("pressing 5 times while one approve is in flight calls the worker once", async () => {
    let calls = 0;
    const card = createApproveCard({ approve: async () => (calls++, { ok: true as const, data: { toast: "Approved." } }) });
    await Promise.all([card.press(), card.press(), card.press(), card.press(), card.press()]);
    expect(calls).toBe(1);
  });

  it("5 worker calls in 50 ms: 1 approval row, 4 already_approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const rs = await Promise.all(Array.from({ length: 5 }, () => approveSequence(db!, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })));
    expect(rs.filter((r) => !r.ok && r.code === "already_approved")).toHaveLength(4);
    expect(await count(db, "select * from approvals")).toBe(1);
  });
});
