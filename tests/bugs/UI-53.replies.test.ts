// UI-53 (retired server-realtime row, D118; a BP-15 key row, rewritten for the browser): open
// screens refresh when a reply check finds something new. After 2 minutes offline, the reply that
// arrived meanwhile raises its alert on the first run after reconnect and the change notice
// (BroadcastChannel "db:changed", D400) tells every open tab within 10 s.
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

describe("UI-53 alerts after a reconnect", () => {
  it("the reply that arrived while offline alerts on reconnect and open tabs get a change notice", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await turnOnAi(db, w.ws);
    const id = await insertReply(db, w, { text: "Yes, please send over the one-pager.", receivedAtMs: T0 });
    const tab = new BroadcastChannel("db:changed");
    const heard = new Promise<unknown>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("no db:changed within 10 s")), 10_000);
      tab.onmessage = (e) => {
        clearTimeout(t);
        resolve(e.data);
      };
    });
    try {
      await processCapturedReplies(db, replyDeps(happyModel("interested"), { nowMs: T0 + 2 * MIN }).deps);
      await expect(heard).resolves.toBeDefined();
      expect((await pendingReplyAlerts(db)).map((a) => a.replyId)).toContain(id);
    } finally {
      tab.close();
    }
  });
});
