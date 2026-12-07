// AI-21: the daily cap is checked BEFORE each call (reserve, then settle), never after spend.
// Cap $1 and a fake model costing $0.30 per call in an endless loop: exactly 3 calls are made
// and the 4th is refused before any HTTP call. A run also has a hard step cap and wall-clock cap.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId, capTo, fixedTransport, message, ledgerTotal } from "../support/cost";
import { callModelWithBudget, RunBudget } from "@/lib/cost/guarded";


let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

// Opus 5.5 output is $20 per million: 15,000 output tokens = $0.30 exactly.
const THIRTY_CENTS = message("claude-opus-5-5", { input_tokens: 0, output_tokens: 15_000 });

describe("AI-21 reserve before every call", () => {
  it("cap $1 at $0.30 a call: 3 calls run, the 4th is refused before the HTTP call", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 1);
    const t = fixedTransport(THIRTY_CENTS);
    const outcomes: string[] = [];
    for (let i = 0; i < 50; i++) {
      const r = await callModelWithBudget(
        { tier: "large", messages: [{ role: "user", content: "go" }], maxTokens: 15_000 },
        { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "drafting", zone: ZONE },
      );
      outcomes.push(r.errorCode ?? r.outcome);
      if (r.outcome !== "ok") break;
    }
    expect(t.calls()).toBe(3);
    expect(outcomes).toEqual(["ok", "ok", "ok", "cost_cap"]);
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.9, 6);
  });

  it("a run's step cap stops a writer/reviewer loop even under the money cap", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = fixedTransport(message("claude-haiku-5-5", { input_tokens: 10, output_tokens: 10 }));
    const runBudget = new RunBudget({ maxCalls: 4, maxWallMs: 600_000, startedAtMs: T0 });
    let stoppedBy: string | null = null;
    for (let i = 0; i < 20; i++) {
      const r = await callModelWithBudget(
        { tier: "small", messages: [{ role: "user", content: "loop" }], maxTokens: 10 },
        { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "drafting", zone: ZONE, runBudget },
      );
      if (r.outcome !== "ok") {
        stoppedBy = r.errorCode;
        break;
      }
    }
    expect(t.calls()).toBe(4);
    expect(stoppedBy).toBe("run_step_cap");
  });

  it("a run's wall-clock cap stops it before the call", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = fixedTransport(message("claude-haiku-5-5", { input_tokens: 1, output_tokens: 1 }));
    const runBudget = new RunBudget({ maxCalls: 100, maxWallMs: 60_000, startedAtMs: T0 });
    const r = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "late" }], maxTokens: 10 },
      { transport: t.transport, nowMs: () => T0 + 61_000, sleep: async () => {}, db, ws, kind: "research", zone: ZONE, runBudget },
    );
    expect(t.calls()).toBe(0);
    expect(r.errorCode).toBe("run_time_cap");
  });
});
