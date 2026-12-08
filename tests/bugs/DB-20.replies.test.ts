// DB-20 (retired server-realtime row, D118; a BP-15 key row, rewritten for the browser): alerts
// never show deleted rows. An alert whose reply no longer exists (erased person, deleted reply)
// is not listed, and an alert payload never carries reply text.
import { describe, expect, it, afterEach } from "vitest";
import { handleReply } from "@/lib/replies/handle";
import { pendingReplyAlerts } from "@/lib/replies/alerts";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, turnOnAi } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-20 alerts never show deleted rows", () => {
  it("an alert for a reply that was deleted is not listed", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await turnOnAi(db, w.ws);
    const id = await insertReply(db, w, { text: "This is timely, tell me more." });
    await handleReply(db, id, replyDeps(happyModel("interested")).deps);
    expect((await pendingReplyAlerts(db)).map((a) => a.replyId)).toContain(id);
    await db.query("delete from reply_drafts where reply_id = $1", [id]);
    await db.query("delete from replies where id = $1", [id]);
    expect((await pendingReplyAlerts(db)).map((a) => a.replyId)).not.toContain(id);
  });
});
