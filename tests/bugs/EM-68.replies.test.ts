// EM-68 re-test for BP-15 (home BP-03e): an approved reply never sends while Gmail reply checks
// are failing. With the last good check 20 minutes old, capture health is BAD and canSend
// refuses the reply with a plain reason.
import { describe, expect, it, afterEach } from "vitest";
import { canSend } from "../support/replies-upstream";
import { approveReply } from "@/lib/approval/reply";
import { handleReply } from "@/lib/replies/handle";
import { replyCards } from "@/lib/replies/cards";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, seedMailbox, turnOnAi, ownerCtx, T0, MIN } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-68 reply checks failing block reply sends", () => {
  it("with reply checks failing for 20 min, the approved reply waits", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await turnOnAi(db, w.ws);
    await seedMailbox(db, w.ws, { checkAgeMs: 20 * MIN, status: "bad", nowMs: T0 + 30 * MIN });
    const id = await insertReply(db, w, { text: "Yes, please send over the one-pager." });
    await handleReply(db, id, replyDeps(happyModel("interested")).deps);
    const card = (await replyCards(db)).find((c) => c.replyId === id)!;
    expect((await approveReply(db, ownerCtx(w.ws), { replyId: id, contentHash: card.contentHash, nowMs: T0 + 30 * MIN })).ok).toBe(true);
    const gate = await canSend(db, { kind: "reply", replyId: id }, { nowMs: T0 + 30 * MIN });
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.reason).toMatch(/repl(y|ies)|check/i);
  });
});
