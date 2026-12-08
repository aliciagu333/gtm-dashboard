// UI-10 (BP-09): the screen sends {sequenceId, version} only. If another tab (or Regenerate) saves
// v2 and the Owner then approves the v1 they saw, the result is stale_version and nothing is
// stored. Client-supplied body or hash is ignored.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ownerCtx } from "../support/drafting";
import { approverCtx, seedSequence, emailBody, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { editStep } from "@/lib/queue/edit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-10 the worker re-reads; the client never supplies content", () => {
  it("v1 rendered, v2 saved in another tab, approve v1: stale_version, no approval", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    expect((await editStep(db, ownerCtx(s.ws), { stepId: s.stepIds[0], body: emailBody("Saved in tab B.") })).ok).toBe(true);
    const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(r).toMatchObject({ ok: false, code: "stale_version" });
    expect(await count(db, "select * from approvals")).toBe(0);
  });
});
