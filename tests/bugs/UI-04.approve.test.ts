// UI-04 (re-test at BP-09): approving card 1 of 3 leaves 2 cards in another tab's deck with no
// reload, through the one `db:changed` notice (D400).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { channelHub } from "../support/queue";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { watchDeck } from "@/lib/queue/deck";
import { publishChanges, CHANGE_CHANNEL } from "@/lib/db/changes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-04 the deck refreshes after an approval", () => {
  it("3 cards, approve 1: the watcher shows 2", async () => {
    db = await openMemoryDb();
    const seqs = [];
    for (let i = 0; i < 3; i++) seqs.push(await seedSequence(db, { domain: `u04-${i}.example.com` }));
    const { FakeChannel } = channelHub();
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    const views: number[] = [];
    const stop = watchDeck(db, seqs[0].ws, { nowMs: T0, channel: new FakeChannel(CHANGE_CHANNEL) }, (d) => views.push(d.cards.length));
    await expect.poll(() => views.at(-1)).toBe(3);
    await approveSequence(db, approverCtx(seqs[0].ws), { sequenceId: seqs[0].sequenceId, version: 1, nowMs: T0 });
    await expect.poll(() => views.at(-1)).toBe(2);
    expect(views.at(-1)).toBe(2);
    stop();
  });
});
