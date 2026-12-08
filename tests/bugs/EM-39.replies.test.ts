// EM-39 re-test for BP-15 (home BP-12a): a reply that arrives at hand-off wins over the send. A
// step already in preflight (the canSend window) is cancelled by the reply insert, and the
// guarded hand-off update that the send worker runs then changes nothing.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, stepStatus, T0 } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-39 reply at hand-off", () => {
  it("a reply recorded 1 s after the gate check cancels the preflight step; the worker's hand-off affects 0 rows", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await db.query("update sequence_steps set status = 'preflight' where id = $1", [w.steps.scheduled]);
    await insertReply(db, w, { text: "Actually, yes, let's talk.", receivedAtMs: T0 + 1000 });
    expect(await stepStatus(db, w.steps.scheduled)).toBe("cancelled");
    const handoff = await db.query("update sequence_steps set status = 'sending' where id = $1 and status = 'preflight' returning id", [w.steps.scheduled]);
    expect(handoff.rows).toHaveLength(0);
  });
});
