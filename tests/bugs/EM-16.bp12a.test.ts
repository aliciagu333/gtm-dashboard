// EM-16 re-test for BP-12a (home BP-09): the approval hash is bound to the bytes sent. Any change
// to the subject, the body or the recipient after approval fails canSend at the approval check.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { canSend, GATE_REASONS } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-16 the gate re-checks the content hash", () => {
  for (const [what, sql] of [
    ["subject", "update message_bodies set subject = subject || '!' where step_id = $1"],
    ["body", "update message_bodies set body = body || ' ' where step_id = $1"],
    ["recipient", "update people set email = 'dana.r@example.com' where id = (select person_id from sequence_steps where id = $1)"],
  ] as const) {
    it(`a changed ${what} is refused with the approval reason`, async () => {
      w = await gateWorld();
      await w.rig.db.raw.query(sql, [w.o.steps[0].id]);
      const r = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
      expect(r).toEqual({ ok: false, check: "approval", reason: GATE_REASONS.approval, unknown: false });
    });
  }
});
