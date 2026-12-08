// BP-09 review fixes (D415): re-approval after an edit re-runs the footer check (GC-F1), and an
// edit or Undo covers every unsent step, including preflight and to_paste (GC-A2, GC-A9).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { approveSequence, undoApproval } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const statuses = async (d: Db, seq: string) =>
  (await d.query<{ status: string }>("select status from sequence_steps where sequence_id = $1 order by step_no", [seq])).rows.map((r) => r.status);

describe("re-approval after an edit (GC-A2 with GC-F1)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Edits after approval void all unsent steps, which block until the Owner re-approves version n+1 with a diff."
  it("an edit that drops the footer cannot be re-approved; nothing is approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    await db.query("update message_bodies set body = 'Hi Dana, a shorter note. Lane' where step_id = $1", [s.stepIds[1]]);
    expect(await statuses(db, s.sequenceId)).toEqual(["blocked", "blocked"]);
    const re = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 2, nowMs: T0 });
    expect(re).toMatchObject({ ok: false, code: "footer_missing" });
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(0);
    expect(await statuses(db, s.sequenceId)).toEqual(["blocked", "blocked"]);
  });
});

describe("every unsent step is covered", () => {
  // @spec: prompts/BP-09-owner-approval.md "Edits after approval void all unsent steps"
  it("an edit blocks a step in preflight or to_paste too", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 3 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await db.query("update sequence_steps set status = 'preflight' where id = $1", [s.stepIds[0]]);
    await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.stepIds[1]]);
    await db.query("update message_bodies set subject = 'changed' where step_id = $1", [s.stepIds[2]]);
    expect(await statuses(db, s.sequenceId)).toEqual(["blocked", "blocked", "blocked"]);
  });

  // @spec: prompts/BP-09-owner-approval.md "Undo before the first send returns the account to awaiting_owner and unsent steps to `ready`"
  it("Undo returns a preflight or to_paste step to ready", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 3 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await db.query("update sequence_steps set status = 'preflight' where id = $1", [s.stepIds[0]]);
    await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.stepIds[1]]);
    expect((await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 })).ok).toBe(true);
    expect(await statuses(db, s.sequenceId)).toEqual(["ready", "ready", "ready"]);
  });
});
