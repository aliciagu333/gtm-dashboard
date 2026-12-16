// UI-04 (BP-08): lists refresh after every verdict through the action wrapper's change notice on
// one BroadcastChannel `db:changed` (D400), not a page revalidation.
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

describe("UI-04 the deck refreshes on the change notice", () => {
  it("3 cards; a verdict in tab A leaves 2 cards in tab B's watcher with no reload", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 3);
    const { FakeChannel } = channelHub();
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    const views: number[] = [];
    const stop = watchDeck(db, ws, { nowMs: T0, channel: new FakeChannel(CHANGE_CHANNEL) }, (d) => views.push(d.cards.length));
    const c = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    await recordVerdict(db, ownerCtx(ws), { itemId: c.id, version: c.version, verdict: "skip", reason: "other" });
    await expect.poll(() => views.at(-1)).toBe(2);
    expect(views.at(-1)).toBe(2);
    stop();
  });
});
