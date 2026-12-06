import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, type Db } from "../support/db";
import { KeyStore, memoryBackend } from "@/lib/ai/keystore";
import { startRun, finishRun } from "@/lib/ai/runlog";
import { maskLogEntry } from "@/lib/ai/log";
import type { ModelResult } from "@/lib/ai/types";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

// D156: short fake key (under the secret-scanner's 20-char run) matching the repo convention.
const PLANTED = "sk-ant-api03-FAKEPLANTED";

const okResult: ModelResult = {
  outcome: "ok",
  text: "ok",
  blocks: [{ type: "text", text: "ok" }],
  stopReason: "end_turn",
  stopDetails: null,
  usage: { input_tokens: 10, output_tokens: 5 },
  model: "claude-haiku-5-5",
  requestId: "req_1",
  attempts: 1,
  costUsd: 0.0001,
  errorCode: null,
  message: null,
  tokenRetries: 0,
  toolUseDropped: false,
};

describe("BP-03a the planted key never leaks (SEC-52)", () => {
  it("backups, diagnostics, logs and audit rows show no `sk-ant-` string", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "no `sk-ant-` string appears"
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

    // The key lives only in its own store, which is separate from the PGlite database.
    const store = new KeyStore({ backend: memoryBackend() });
    await store.save(PLANTED);
    expect(await store.get()).toBe(PLANTED);

    // A full run is recorded in the run log (ids only, masked).
    const { runId } = await startRun(db, { ws, jobType: "researcher", model: "claude-haiku-5-5", promptVersion: "r-v1" });
    await finishRun(db, runId, { result: okResult, input: { prompt: `use key ${PLANTED}` }, output: { text: "done" } });

    // Scan the backup (a full dump), the audit log and a diagnostics export.
    const dump = await snapshot(db);
    const dumpText = Buffer.from(await (dump as Blob).arrayBuffer()).toString("latin1");
    const audit = JSON.stringify((await db.query("select * from audit_log")).rows);
    const runs = JSON.stringify((await db.query("select * from agent_runs")).rows);
    const diagnostics = JSON.stringify(maskLogEntry({ code: "run_done", context: { key: PLANTED, note: "finished" } }));

    for (const blob of [dumpText, audit, runs, diagnostics]) {
      expect(blob).not.toContain("sk-ant-");
    }
  });
});
