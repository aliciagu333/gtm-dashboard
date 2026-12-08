// DB-07 re-test for BP-12b (home BP-32): every BP-12b control is the Owner's in v1 (D118); any
// other role, such as a stale admin claim, is refused and nothing changes.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { idem } from "../support/outreach";
import { pauseWorkspace, resumeWorkspace, undoSend } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-07 non-Owner roles are refused", () => {
  it("admin and member: pause, resume and Undo are refused", async () => {
    w = await zoneWorld("America/Los_Angeles");
    for (const role of ["admin", "member", "viewer"] as const) {
      const ctx = { role, ws: w.rig.ws, actorId: null };
      expect((await pauseWorkspace(w.rig.db, ctx, { idempotencyId: idem("p"), nowMs: w.rig.clock.now })).ok).toBe(false);
      expect((await resumeWorkspace(w.rig.db, ctx, { idempotencyId: idem("r"), nowMs: w.rig.clock.now })).ok).toBe(false);
      expect((await undoSend(w.rig.db, ctx, { sequenceId: w.o.sequenceId, idempotencyId: idem("u") })).ok).toBe(false);
    }
    const p = await w.rig.db.query<{ p: unknown }>("select paused_at as p from workspaces");
    expect(p.rows[0].p).toBeNull();
  });
});
