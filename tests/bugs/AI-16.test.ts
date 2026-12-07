// AI-16: a founder-set org/workspace spend limit returns 400 invalid_request_error with the
// message "You have reached your specified API usage limits". It maps to the same
// spend-paused state, never to a "bug".
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId, errorTransport } from "../support/cost";
import { classifyError } from "@/lib/ai/errors";
import { callModelWithBudget } from "@/lib/cost/guarded";
import { budgetStatus } from "@/lib/cost/reservation";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const LIMIT_400 = {
  type: "error",
  error: {
    type: "invalid_request_error",
    message: "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.",
  },
};

describe("AI-16 user-set spend limit (400) is spend_paused, not a bug", () => {
  it("classifies the 400 by its message prefix as spend_limit", () => {
    const c = classifyError({ status: 400, headers: {}, body: LIMIT_400 });
    expect(c.kind).toBe("spend_limit");
    expect(c.retryable).toBe(false);
  });

  it("an ordinary 400 stays a bad request", () => {
    const c = classifyError({ status: 400, headers: {}, body: { type: "error", error: { type: "invalid_request_error", message: "max_tokens: field required" } } });
    expect(c.kind).toBe("bad_request");
  });

  it("the state becomes spend_paused after one call", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = errorTransport(400, LIMIT_400);
    const r = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 50 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "drafting", zone: ZONE },
    );
    expect(t.calls()).toBe(1);
    expect(r.errorCode).toBe("spend_limit");
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).spendPaused).toBe(true);
  });
});
