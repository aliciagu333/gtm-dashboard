// UI-52 (BP-08): the same card in two tabs: when one tab reviews it, the other learns through the
// `db:changed` notice and marks it "Already reviewed"; acting there changes nothing.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedDeck, channelHub } from "../support/queue";
import { ownerCtx, T0 } from "../support/drafting";
import { loadDeck, recordVerdict, watchDeck } from "@/lib/queue/deck";
import { publishChanges, CHANGE_CHANNEL } from "@/lib/db/changes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-52 two tabs, one card", () => {
  it("tab B sees 'Already reviewed' and its verdict returns already_reviewed", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 2);
    const { FakeChannel } = channelHub();
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    const card = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    let tabB: { reviewedIds: string[] } = { reviewedIds: [] };
    const stop = watchDeck(db, ws, { nowMs: T0, channel: new FakeChannel(CHANGE_CHANNEL), keepReviewed: [card.id] }, (d) => (tabB = d));
    await recordVerdict(db, ownerCtx(ws), { itemId: card.id, version: card.version, verdict: "later" });
    await expect.poll(() => tabB.reviewedIds).toContain(card.id);
    const r = await recordVerdict(db, ownerCtx(ws), { itemId: card.id, version: card.version, verdict: "skip", reason: "other" });
    expect(r).toMatchObject({ ok: false, code: "already_reviewed" });
    stop();
  });
});
