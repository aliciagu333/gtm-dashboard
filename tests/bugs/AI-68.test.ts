// AI-68: every run row carries a non-null request_id (DB constraint) so a cost spike can be
// traced to a workspace and agent.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { startRun, finishRun, getRun } from "@/lib/ai/runlog";
import type { ModelResult } from "@/lib/ai/types";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const result: ModelResult = {
  outcome: "ok", text: "ok", blocks: [], stopReason: "end_turn", stopDetails: null,
  usage: { input_tokens: 1, output_tokens: 1 }, model: "claude-haiku-5-5", requestId: "req_42",
  attempts: 1, costUsd: 0.001, errorCode: null, message: null, tokenRetries: 0, toolUseDropped: false,
};

describe("AI-68 every run is attributed", () => {
  it("stores a non-null request_id", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const { runId } = await startRun(db, { ws, jobType: "researcher", model: "claude-haiku-5-5", promptVersion: "v1" });
    await finishRun(db, runId, { result });
    expect((await getRun(db, runId))!.request_id).toBe("req_42");
  });

  it("the DB rejects a run with a null request_id", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await expect(
      db.query(
        "insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, status, request_id) values ($1,'x','t','m','v','ok', null)",
        [ws],
      ),
    ).rejects.toBeTruthy();
  });
});
