// CC-31 (BP-09): no optimistic "Approved". The card's state comes from the worker's typed result:
// a failed or thrown approve leaves the item in the deck with an error, and Undo before the first
// send puts the steps back to ready and the account to awaiting_owner (D410). BP-12b re-tests
// the cancelled send job.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence } from "../support/approval";
import { createApproveCard } from "@/lib/approval/card-state";
import { approveSequence, undoApproval } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("CC-31 the UI never claims an approval the database did not make", () => {
  it("a failing approve shows an error and keeps the card pending; a throw (network) does too", async () => {
    const failing = createApproveCard({ approve: async () => ({ ok: false as const, code: "stale_version", message: "This changed. Review again" }) });
    await failing.press();
    expect(failing.state).toEqual({ status: "pending", message: "This changed. Review again" });
    const throwing = createApproveCard({
      approve: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await throwing.press();
    expect(throwing.state.status).toBe("pending");
    expect(throwing.state.message).toMatch(/not approved/i);
  });

  it("Undo before the first send: steps ready, account awaiting_owner", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect((await undoApproval(db, approverCtx(s.ws), { sequenceId: s.sequenceId, nowMs: T0 })).ok).toBe(true);
    const st = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1", [s.sequenceId]);
    expect(st.rows.map((r) => r.status)).toEqual(["ready", "ready"]);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("awaiting_owner");
  });
});
