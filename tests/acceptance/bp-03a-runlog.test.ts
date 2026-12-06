import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { startRun, finishRun, getRun, linkOutput, runForOutput } from "@/lib/ai/runlog";
import { hashPerson } from "@/lib/ai/mask";
import type { ModelResult } from "@/lib/ai/types";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

const okResult: ModelResult = {
  outcome: "ok",
  text: "A short draft.",
  blocks: [{ type: "text", text: "A short draft." }],
  stopReason: "end_turn",
  stopDetails: null,
  usage: { input_tokens: 1000, output_tokens: 500 },
  model: "claude-sonnet-5-5",
  requestId: "req_abc123",
  attempts: 1,
  costUsd: 0.007,
  errorCode: null,
  message: null,
  tokenRetries: 0,
  toolUseDropped: false,
};

describe("BP-03a local run log (F-X-07)", () => {
  it("a draft created by an agent links to its run, and the run shows model, prompt version and cost", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "it links to its run, and the run shows model, prompt version and cost"
    db = await openMemoryDb();
    const ws = await WS(db);
    const { runId } = await startRun(db, { ws, jobType: "sequence_drafter", model: "claude-sonnet-5-5", promptVersion: "seq-v3" });
    await finishRun(db, runId, { result: okResult });
    const { outputId } = await linkOutput(db, { ws, runId, kind: "draft" });

    const joined = await runForOutput(db, outputId);
    expect(joined).not.toBeNull();
    expect(joined!.model).toBe("claude-sonnet-5-5");
    expect(joined!.prompt_version).toBe("seq-v3");
    expect(Number(joined!.cost_usd)).toBeCloseTo(0.007, 6);

    const row = await getRun(db, runId);
    expect(row!.request_id).toBe("req_abc123");
    expect(row!.outcome).toBe("ok");
  });
});

describe("BP-03a run-log masking (DB-92)", () => {
  it("a run's inputs containing an email and a name are stored hashed in the run log", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the run log stores them hashed"
    db = await openMemoryDb();
    const ws = await WS(db);
    const { runId } = await startRun(db, { ws, jobType: "contact_finder", model: "claude-haiku-5-5", promptVersion: "cf-v1" });
    await finishRun(db, runId, {
      result: okResult,
      personValues: ["jane@acme.com", "Jane Doe"],
      input: { note: "email jane@acme.com for Jane Doe" },
      output: { summary: "reached Jane Doe at jane@acme.com" },
    });
    const row = await getRun(db, runId);
    const serialized = JSON.stringify(row);
    expect(serialized).not.toContain("jane@acme.com");
    expect(serialized).not.toContain("Jane Doe");
    const emailHash = await hashPerson("jane@acme.com");
    expect(JSON.stringify(row!.person_ids)).toContain(emailHash);
  });
});
