// JOB-28 (retired with the server design, D118; a BP-15 key row): inbound handling is fast and
// idempotent with no retry storm. The same captured reply handled 3 times (and twice at once)
// gives one triage pair, one draft, one card and one alert pair; two replies in a minute from the
// same account give one account move and a card each.
import { describe, expect, it, afterEach } from "vitest";
import { handleReply, processCapturedReplies } from "@/lib/replies/handle";
import { replyCards } from "@/lib/replies/cards";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, turnOnAi, count, T0 } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-28 idempotent reply handling", () => {
  it("handling one reply 3 times (2 at once) makes one draft, one card, one alert pair and 2 triage calls", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await turnOnAi(db, w.ws);
    const id = await insertReply(db, w, { text: "This is timely, tell me more." });
    const model = happyModel("interested");
    const { deps } = replyDeps(model);
    await Promise.all([handleReply(db, id, deps), handleReply(db, id, deps)]);
    await processCapturedReplies(db, deps);
    expect(model.byTier("small")).toHaveLength(2);
    expect(await count(db, "select count(*)::int as n from reply_drafts where reply_id = $1", [id])).toBe(1);
    expect((await replyCards(db)).filter((c) => c.replyId === id)).toHaveLength(1);
    expect(await count(db, "select count(*)::int as n from notifications_outbox where payload::text like $1", [`%${id}%`])).toBe(2);
  });

  it("two replies in a minute from the same account: one move to replied, each reply handled once", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const a = await insertReply(db, w, { text: "Who is this?", receivedAtMs: T0 });
    const b = await insertReply(db, w, { text: "Actually, send me the one-pager.", from: w.colleagueEmail, personId: w.colleagueId, receivedAtMs: T0 + 30_000 });
    const done = await processCapturedReplies(db, replyDeps().deps);
    expect(done.map((r) => r.replyId).sort()).toEqual([a, b].sort());
    expect(await count(db, "select count(*)::int as n from account_status_history h where h.account_id = $1 and row_to_json(h)::text like '%replied%'", [w.accountId])).toBe(1);
    expect(await processCapturedReplies(db, replyDeps().deps)).toHaveLength(0);
  });
});
