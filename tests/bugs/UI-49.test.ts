// UI-49 (re-test at BP-09; home BP-32): one canApprove() drives both the button and the worker.
// For every role and item state the screen's enabled state equals what the worker allows (v1:
// Owner; BP-32 adds the other roles). A policy block carries a reason (aria-describedby).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence } from "../support/approval";
import { approveSequence, getApprovalView } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-49 the view and the worker agree", () => {
  it("for each role and for unusual vs plain items, approveEnabled ⇔ the worker approves", async () => {
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      for (const title of ["Head of Support", "CEO"]) {
        db = await openMemoryDb();
        const s = await seedSequence(db, { title });
        const view = await getApprovalView(db, s.ws, s.sequenceId, { role });
        const r = await approveSequence(db, approverCtx(s.ws, { role }), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
        expect(view.approveEnabled, `${role}/${title}`).toBe(r.ok);
        if (!view.approveEnabled) expect(view.disabledReason?.length ?? 0).toBeGreaterThan(0);
        await db.close();
        db = null;
      }
    }
  });
});
