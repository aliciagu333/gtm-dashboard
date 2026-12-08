// DB-21 (retired server-realtime row, D118; a BP-15 key row, rewritten for the browser): alerts
// survive a missed check and load. A check that ran 4 minutes late still alerts inside 5 minutes
// of capture, and 50 positive replies in one pass each get their alert.
import { describe, expect, it, afterEach } from "vitest";
import { processCapturedReplies } from "@/lib/replies/handle";
import { pendingReplyAlerts } from "@/lib/replies/alerts";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, turnOnAi, T0, MIN } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-21 alerts under a missed check and load", () => {
  it("a late run still alerts within 5 minutes of capture, for every one of 50 replies", async () => {
    db = await openMemoryDb();
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      const w = await replyWorld(db, { domain: `db21-${i}.example.com` });
      if (i === 0) await turnOnAi(db, w.ws);
      ids.push(await insertReply(db, w, { text: "Yes, please send over the one-pager.", receivedAtMs: T0 }));
    }
    await processCapturedReplies(db, replyDeps(happyModel("interested"), { nowMs: T0 + 4 * MIN }).deps);
    const alerts = await pendingReplyAlerts(db);
    for (const id of ids) {
      const a = alerts.find((x) => x.replyId === id);
      expect(a, id).toBeDefined();
      expect(Date.parse(a!.createdAt) - T0).toBeLessThanOrEqual(5 * MIN);
    }
  });
});
