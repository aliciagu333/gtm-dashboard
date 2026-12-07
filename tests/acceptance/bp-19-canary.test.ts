// BP-19 tests-first (Tier 1): AT3, the Owner-approved canary and automatic rollback (LG-4, LG-5).
//
// Module API these tests fix:
//   @/lib/learning/canary
//     createLearningCanary(db) -> LearningCanary (src/lib/contracts/learning-canary.ts) over `learning_canaries`
//     keepLesson(db, ctx, { lessonId, idempotencyId }) -> ActionResult
//        proposed -> canary (share ≤ 0.20, approved_by = the Owner); canary -> kept. Audit "lesson.keep".
//     undoLesson(db, ctx, { lessonId, idempotencyId }) -> ActionResult  canary|kept -> undone. Audit "lesson.undo".
//     canaryStatus(db, ws, bucket) -> { lessonId, changeId, share, state } | null
//     checkCanaries(db, ws, { healthOf }) -> [{ changeId, rolledBack, trigger }]
//        rolls back on LG-5 breach, records it, tells the Owner (notify-founder), never expands.
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem } from "../support/stage";
import { OWNER_ID, clearLearningProviders, learningWorkspace, sampleProposal } from "../support/learning";
import { proposeLesson } from "@/lib/learning/guardrails";
import { canaryStatus, checkCanaries, keepLesson, undoLesson } from "@/lib/learning/canary";
import { CANARY_MAX_SHARE, type CanaryHealth } from "@/lib/contracts/learning-canary";

let db: Db | null = null;
afterEach(async () => {
  clearLearningProviders();
  await db?.close();
  db = null;
});

const healthy: CanaryHealth = { sends: 120, bounceRate: 0.004, complaintRate: 0, ownerRejectRateDelta: 0.02, probWorse: 0.4 };

async function proposed(d: Db, ws: string, bucket = "first_email_length") {
  const r = await proposeLesson(d, ws, sampleProposal({ bucket }));
  if (!r.ok) throw new Error(`sample proposal refused: ${r.reason}`);
  return r.lessonId;
}
const status = async (d: Db, id: string) => (await d.query<{ status: string }>("select status from lessons where id = $1", [id])).rows[0].status;

describe("AT3 a change waits for the Owner, runs at canary ≤20%, and rolls back by itself", () => {
  it("a proposed change does nothing until the Owner presses Keep; then it runs at ≤20% with the Owner as approver", async () => {
    // @spec: prompts/BP-19-learning-loop.md AT3 "A proposed change waits for the Owner's Keep, runs at canary ≤20%"
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const id = await proposed(db, ws);
    expect(await canaryStatus(db, ws, "first_email_length")).toBeNull();
    const r = await keepLesson(db, ctx, { lessonId: id, idempotencyId: idem("keep") });
    expect(r.ok).toBe(true);
    const s = await canaryStatus(db, ws, "first_email_length");
    expect(s?.state).toBe("running");
    expect(s!.share).toBeGreaterThan(0);
    expect(s!.share).toBeLessThanOrEqual(CANARY_MAX_SHARE);
    expect(await status(db, id)).toBe("canary");
    const row = await db.query<{ approved_by: string }>("select approved_by from learning_canaries where bucket = 'first_email_length'");
    expect(row.rows[0].approved_by).toBe(OWNER_ID);
    expect(await count(db, "select 1 from audit_log where action = 'lesson.keep'")).toBe(1);
    expect(await count(db, "select 1 from lesson_decisions where lesson_id = $1 and decision = 'keep'", [id])).toBe(1);
  });

  it("only the Owner can Keep or Undo (LG-4); an Admin, Member or Viewer is refused and nothing changes", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const id = await proposed(db, ws);
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await keepLesson(db, { ...ctx, role }, { lessonId: id, idempotencyId: idem("keep") });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("forbidden");
    }
    expect(await status(db, id)).toBe("proposed");
    expect(await count(db, "select 1 from learning_canaries")).toBe(0);
  });

  it("the proposer is never the applier (LG-4)", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const r0 = await proposeLesson(db, ws, sampleProposal({ proposedBy: OWNER_ID, bucket: "cta" }));
    expect(r0.ok).toBe(true);
    const r = await keepLesson(db, ctx, { lessonId: r0.ok ? r0.lessonId : "", idempotencyId: idem("keep") });
    expect(r.ok).toBe(false);
    expect(await count(db, "select 1 from learning_canaries")).toBe(0);
  });

  it("one change per bucket per cycle (LG-4): a second Keep in the same bucket is refused", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const a = await proposed(db, ws, "subject");
    const b = await proposed(db, ws, "subject");
    expect((await keepLesson(db, ctx, { lessonId: a, idempotencyId: idem("keep") })).ok).toBe(true);
    expect((await keepLesson(db, ctx, { lessonId: b, idempotencyId: idem("keep") })).ok).toBe(false);
    expect(await status(db, b)).toBe("proposed");
    expect(await count(db, "select 1 from learning_canaries where bucket = 'subject'")).toBe(1);
  });

  it("Keep again after the canary week applies it fully; Undo reverts and stops the canary", async () => {
    // @spec: docs/spec/LEARNING.md §4 "Keep applies the change beyond the canary. Undo reverts to the last known-good version"
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const a = await proposed(db, ws, "subject");
    await keepLesson(db, ctx, { lessonId: a, idempotencyId: idem("keep") });
    expect((await keepLesson(db, ctx, { lessonId: a, idempotencyId: idem("keep") })).ok).toBe(true);
    expect(await status(db, a)).toBe("kept");
    const b = await proposed(db, ws, "cta");
    await keepLesson(db, ctx, { lessonId: b, idempotencyId: idem("keep") });
    expect((await undoLesson(db, ctx, { lessonId: b, idempotencyId: idem("undo") })).ok).toBe(true);
    expect(await status(db, b)).toBe("undone");
    expect(await canaryStatus(db, ws, "cta")).toBeNull();
    expect(await count(db, "select 1 from audit_log where action = 'lesson.undo'")).toBe(1);
  });

  const breaches: Array<[string, Partial<CanaryHealth>]> = [
    ["bounces above 1%", { bounceRate: 0.011 }],
    ["complaints at 0.1%", { complaintRate: 0.001 }],
    ["Owner reject rate up 15 points", { ownerRejectRateDelta: 0.15 }],
    ["P(worse) at 0.9", { probWorse: 0.9 }],
  ];
  it.each(breaches)("rolls back by itself on %s, records it and tells the Owner (LG-5)", async (_label, breach) => {
    // @spec: prompts/BP-19-learning-loop.md AT3 "rolls back by itself if bounces >1%, complaints reach 0.1%, the reject rate rises 15 points, or P(worse) ≥0.9; the Owner is told"
    db = await openMemoryDb();
    const { ctx, ws, notifier } = await learningWorkspace(db);
    const id = await proposed(db, ws, "subject");
    await keepLesson(db, ctx, { lessonId: id, idempotencyId: idem("keep") });
    const out = await checkCanaries(db, ws, { healthOf: async () => ({ ...healthy, ...breach }) });
    expect(out.filter((o) => o.rolledBack).length).toBe(1);
    expect(await status(db, id)).toBe("rolled_back");
    expect(await canaryStatus(db, ws, "subject")).toBeNull();
    expect(await count(db, "select 1 from lesson_decisions where lesson_id = $1 and decision = 'rollback'", [id])).toBe(1);
    expect(await count(db, "select 1 from audit_log where action = 'lesson.rollback'")).toBe(1);
    const told = await notifier.unread(ws);
    expect(told.length).toBe(1);
    expect(told[0].link?.startsWith("/")).toBe(true);
  });

  it("a healthy canary is left running at its size and is never expanded without the Owner", async () => {
    // @spec: docs/spec/LEARNING.md §4 "No answer within 7 days: the change stays at canary size and is never expanded"
    db = await openMemoryDb();
    const { ctx, ws, notifier } = await learningWorkspace(db);
    const id = await proposed(db, ws, "subject");
    await keepLesson(db, ctx, { lessonId: id, idempotencyId: idem("keep") });
    const before = (await canaryStatus(db, ws, "subject"))!.share;
    const out = await checkCanaries(db, ws, { healthOf: async () => healthy });
    expect(out.every((o) => !o.rolledBack)).toBe(true);
    expect((await canaryStatus(db, ws, "subject"))!.share).toBe(before);
    expect(await status(db, id)).toBe("canary");
    expect(await notifier.unread(ws)).toEqual([]);
  });

  it("a rollback still happens when telling the Owner fails (the safety step comes first)", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    const id = await proposed(db, ws, "subject");
    await keepLesson(db, ctx, { lessonId: id, idempotencyId: idem("keep") });
    clearLearningProviders(); // notify-founder back to NOT_BUILT (throws)
    const out = await checkCanaries(db, ws, { healthOf: async () => ({ ...healthy, bounceRate: 0.05 }) });
    expect(out[0].rolledBack).toBe(true);
    expect(await status(db, id)).toBe("rolled_back");
  });
});
