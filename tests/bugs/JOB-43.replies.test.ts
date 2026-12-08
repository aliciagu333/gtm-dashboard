// JOB-43 re-test for BP-15 (home BP-03d): reply processing is a scheduled job that writes a
// heartbeat each run, so a silent stop is visible to the watchdog.
import { describe, expect, it, afterEach } from "vitest";
import { processCapturedReplies } from "@/lib/replies/handle";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, count } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-43 reply job heartbeat", () => {
  it("each processing run records a heartbeat for a reply job", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await insertReply(db, w, { text: "Who is this?" });
    const beats = () => count(db!, "select count(*)::int as n from job_heartbeats h join jobs j on j.id = h.job_id where j.kind like 'reply%'");
    const before = await beats();
    await processCapturedReplies(db, replyDeps().deps);
    expect(await beats()).toBeGreaterThan(before);
  });
});
