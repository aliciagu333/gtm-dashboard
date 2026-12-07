// AI-67: the idempotency key includes the payload hash, so the same key with a different
// payload makes a different run; the same payload dedupes.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { jobKey, enqueue } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-67 idempotency key includes the payload", () => {
  it("different payloads produce different keys", () => {
    const a = jobKey("research", "ws1", { accountId: "a" });
    const b = jobKey("research", "ws1", { accountId: "b" });
    expect(a).not.toEqual(b);
    expect(jobKey("research", "ws1", { accountId: "a" })).toEqual(a);
  });

  it("the same kind+payload dedupes, a different payload enqueues a new job", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const first = await enqueue(db, { ws, kind: "research", payload: { accountId: "a" }, runAfterMs: 0 });
    const dup = await enqueue(db, { ws, kind: "research", payload: { accountId: "a" }, runAfterMs: 0 });
    const other = await enqueue(db, { ws, kind: "research", payload: { accountId: "b" }, runAfterMs: 0 });
    expect(first.enqueued).toBe(true);
    expect(dup.enqueued).toBe(false);
    expect(other.enqueued).toBe(true);
    const n = (await db.query<{ n: number }>("select count(*)::int as n from jobs")).rows[0].n;
    expect(n).toBe(2);
  });
});
