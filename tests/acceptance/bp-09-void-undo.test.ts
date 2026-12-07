// BP-09 acceptance: edits after approval void it for every unsent step (GC-A2), re-approval of
// version n+1 with a diff (D410), and Undo until the first send (GC-A9, UI-43).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ownerCtx } from "../support/drafting";
import { approverCtx, seedSequence, markFirstSent, emailBody, count } from "../support/approval";
import { approveSequence, undoApproval, getApprovalView } from "@/lib/approval/approve";
import { editStep } from "@/lib/queue/edit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const statuses = async (d: Db, seq: string) =>
  (await d.query<{ status: string }>("select status from sequence_steps where sequence_id = $1 order by step_no", [seq])).rows.map((r) => r.status);

describe("an edit after approval voids it for every unsent step (GC-A2)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given an approved sequence with step 1 sent When step 3 is edited in any tab Then steps 2–4 are blocked until the Owner re-approves version n+1 with a diff (GC-A2)."
  it("step 1 sent, step 3 edited: steps 2–4 blocked, the approval voided with a reason, and re-approving v2 with a diff approves them", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 4 });
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    await markFirstSent(db, s);
    const edit = await editStep(db, ownerCtx(s.ws), { stepId: s.stepIds[2], body: emailBody("A shorter third note.") });
    expect(edit.ok).toBe(true);
    expect(await statuses(db, s.sequenceId)).toEqual(["sent", "blocked", "blocked", "blocked"]);
    const a = await db.query<{ undone_at: string | null; void_reason: string | null }>("select undone_at, void_reason from approvals");
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0].undone_at).not.toBeNull();
    expect(a.rows[0].void_reason).toMatch(/edit/i);
    const v = (await db.query<{ version: number }>("select version from sequences where id = $1", [s.sequenceId])).rows[0].version;
    expect(v).toBe(2);

    const view = await getApprovalView(db, s.ws, s.sequenceId);
    expect(view.needsReapproval).toBe(true);
    expect(view.diff.map((d) => d.stepNo)).toEqual([3]);
    expect(view.diff[0].after).toContain("A shorter third note.");
    expect(view.diff[0].before).not.toContain("A shorter third note.");

    const old = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(old).toMatchObject({ ok: false, code: "stale_version" });
    const re = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 2, nowMs: T0 });
    expect(re.ok).toBe(true);
    expect(await statuses(db, s.sequenceId)).toEqual(["sent", "approved", "approved", "approved"]);
    const live = await db.query<{ subject_version: number }>("select subject_version from approvals where undone_at is null");
    expect(live.rows).toEqual([{ subject_version: 2 }]);
  });

  // @spec: docs/spec/DATA_MODEL.md "T: a content change voids the approval by setting undone_at (with a void reason), so a voided approval never matches can_send"
  it("a content change made outside the edit action (raw update) still voids the approval and blocks the unsent steps", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await db.query("update message_bodies set subject = 'changed' where step_id = $1", [s.stepIds[1]]);
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(0);
    expect(await statuses(db, s.sequenceId)).toEqual(["blocked", "blocked"]);
  });

  // @spec: docs/spec/DATA_MODEL.md "C: unique (subject_type, subject_id, content_hash) among rows with undone_at null (D410)"
  it("after a void the same content can be approved again (unique only among rows not undone)", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect((await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 })).ok).toBe(true);
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    expect(await count(db, "select * from approvals")).toBe(2);
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(1);
  });
});

describe("Undo until the first send (GC-A9, UI-43, D410)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given an approval with the first send tomorrow When the Owner presses Undo Then nothing sends; after the first send there is no Undo (GC-A9)."
  it("Undo before the first send: steps back to ready, account back to awaiting_owner, approval undone; idempotent", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 3 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await db.query("update sequence_steps set status = 'scheduled' where id = $1", [s.stepIds[0]]);
    const u = await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 });
    expect(u.ok).toBe(true);
    expect(await statuses(db, s.sequenceId)).toEqual(["ready", "ready", "ready"]);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("awaiting_owner");
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(0);
    expect(await count(db, "select * from sends")).toBe(0);
    expect(await count(db, "select * from audit_log where action like 'approval.undo%'")).toBe(1);
    const again = await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 });
    expect(again.ok).toBe(false);
    expect(await statuses(db, s.sequenceId)).toEqual(["ready", "ready", "ready"]);
  });

  // @spec: prompts/BP-09-owner-approval.md "| DECK.undo | \"Undo\" in the toast or on the account | Owner | Approved, first send not yet out | Presses it | Back to \"Needs review\"; status line | approvals.undone_at; steps back; audit row | After first send: no Undo, plain reason |"
  it("after the first send Undo is refused with the plain reason and nothing changes", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 3 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await markFirstSent(db, s);
    const u = await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 });
    expect(u).toMatchObject({ ok: false, code: "already_sent" });
    if (!u.ok) expect(u.message).toBe("Already sent – can't undo");
    expect(await statuses(db, s.sequenceId)).toEqual(["sent", "approved", "approved"]);
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(1);
    const view = await getApprovalView(db, s.ws, s.sequenceId);
    expect(view.canUndo).toBe(false);
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Undo (Owner only; Admins can pause) works until the first send"
  it("Undo is the Owner's only, and never from a job", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    for (const ctx of [approverCtx(s.ws, { role: "admin" }), approverCtx(s.ws, { actorKind: "job", gesture: null })]) {
      expect((await undoApproval(db, ctx, { sequenceId: s.sequenceId, nowMs: T0 })).ok).toBe(false);
    }
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(1);
  });

  // @spec: prompts/BP-09-owner-approval.md "Undo before the first send moves the account back to awaiting_owner and its unsent steps approved/scheduled → ready, so the card shows \"Needs review\""
  it("after Undo the view reads Needs review and canUndo is false", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect((await getApprovalView(db, s.ws, s.sequenceId)).canUndo).toBe(true);
    await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 });
    const v = await getApprovalView(db, s.ws, s.sequenceId);
    expect(v.statusWords).toBe("Needs review");
    expect(v.canUndo).toBe(false);
  });
});
