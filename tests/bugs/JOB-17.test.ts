// JOB-17: an old tab's leader must not run a job stored by a newer app version; it is held
// and the tab is told to reload ("Update ready").
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { enqueue, claimDueJobs, pickNewerVersionJobs, CURRENT_JOB_SCHEMA_VERSION } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-17 version skew between tabs and stored jobs", () => {
  it("does not claim a job from a newer schema version, and flags update ready", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    await enqueue(db, { ws, kind: "research", payload: {}, runAfterMs: 0, schemaVersion: CURRENT_JOB_SCHEMA_VERSION + 1 });
    const due = await claimDueJobs(db, 1000);
    expect(due).toEqual([]);
    const newer = await pickNewerVersionJobs(db);
    expect(newer.length).toBe(1);
  });
});
