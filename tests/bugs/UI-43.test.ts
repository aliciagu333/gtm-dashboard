// UI-43 (BP-09): Undo truly undoes until the first send (GC-A9, no timed hold, D84): unsent steps
// approved/scheduled → ready, 0 send jobs. After the first send: "Already sent – can't undo" and
// nothing changes.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, markFirstSent, count } from "../support/approval";
import { approveSequence, undoApproval } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const steps = async (d: Db, id: string) => (await d.query<{ status: string }>("select status from sequence_steps where sequence_id = $1 order by step_no", [id])).rows.map((r) => r.status);

describe("UI-43 Undo", () => {
  it("before the first send: 0 sends, steps ready", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect((await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 })).ok).toBe(true);
    expect(await steps(db, s.sequenceId)).toEqual(["ready", "ready"]);
    expect(await count(db, "select * from sends")).toBe(0);
  });

  it("after the first send: refused with the plain reason, nothing changes", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await markFirstSent(db, s);
    const r = await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 });
    expect(r).toEqual({ ok: false, code: "already_sent", message: "Already sent – can't undo" });
    expect(await steps(db, s.sequenceId)).toEqual(["sent", "approved"]);
  });
});
