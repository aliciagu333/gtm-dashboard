// EM-29: Google tokens and the AI key are never stored or logged in plaintext — the run log,
// job payloads and any backup carry no ya29./sk-ant- pattern.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, snapshot, type Db, allowResearchJobs } from "../support/db";
import { enqueue } from "@/lib/jobs/queue";
import { maskLogEntry } from "@/lib/ai/log";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-29 no token or key in jobs, logs or backups", () => {
  it("a job payload and the backup dump carry no secret patterns", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    // The queue stores ids only; a payload is never a place for a token.
    await enqueue(db, { ws, kind: "research", payload: { accountId: "acc_1" }, runAfterMs: 0 });
    const dump = await snapshot(db);
    const text = Buffer.from(await (dump as Blob).arrayBuffer()).toString("latin1");
    expect(text).not.toMatch(/ya29\./);
    expect(text).not.toMatch(/sk-ant-/);
  });

  it("a log entry built from a token is masked", () => {
    const entry = maskLogEntry({ code: "x", context: { access_token: "ya29.SECRET", key: "sk-ant-api03-SECRET" } });
    expect(JSON.stringify(entry)).not.toContain("ya29.SECRET");
    expect(JSON.stringify(entry)).not.toContain("sk-ant-api03-SECRET");
  });
});
