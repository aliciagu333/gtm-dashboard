// UI-07 (re-test at BP-09): Back to a stale page and A again returns already_approved; still
// exactly one approvals row.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-07 approve twice from a stale page", () => {
  it("the second approve is already_approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    expect((await approveSequence(db, approverCtx(s.ws, { gesture: "key" }), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    const again = await approveSequence(db, approverCtx(s.ws, { gesture: "key" }), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(again).toMatchObject({ ok: false, code: "already_approved" });
    expect(await count(db, "select * from approvals")).toBe(1);
  });
});
