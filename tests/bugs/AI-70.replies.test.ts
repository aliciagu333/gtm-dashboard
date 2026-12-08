// AI-70 re-test for BP-15 (home BP-03a): during a model outage, opt-outs are still handled by code
// within 1 minute, nothing is sent to the account, and other replies wait in Needs you without a
// draft (degraded mode), never dropped.
import { describe, expect, it, afterEach } from "vitest";
import { handleReply } from "@/lib/replies/handle";
import { replyCards } from "@/lib/replies/cards";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, fakeAnthropic, turnOnAi, stepStatus, count, T0 } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-70 opt-outs during a model outage", () => {
  it("529 for an hour: 'please remove me' is suppressed within 1 min; a positive reply still becomes a card without a draft", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await turnOnAi(db, w.ws);
    const stop = await insertReply(db, w, { text: "please remove me", receivedAtMs: T0 });
    const { deps, suppression } = replyDeps(fakeAnthropic({ outage: true }), { nowMs: T0 + 60_000 });
    await handleReply(db, stop, deps);
    expect(await suppression.isSuppressed(w.ws, { email: w.personEmail })).toBe(true);
    expect(await stepStatus(db, w.steps.scheduled)).toBe("cancelled");
    expect(await count(db, "select count(*)::int as n from sends where account_id = $1 and status in ('queued','sending')", [w.accountId])).toBe(0);

    const w2 = await replyWorld(db, { domain: "ostara.example.com" });
    const pos = await insertReply(db, w2, { text: "This is timely, tell me more." });
    const res = await handleReply(db, pos, deps);
    expect(res.status).toBe("needs_owner");
    expect(res.draftId).toBeNull();
    expect((await replyCards(db)).map((c) => c.replyId)).toContain(pos);
  });
});
