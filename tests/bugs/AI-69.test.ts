// AI-69: the first call of a new structured-output schema gets a longer timeout once
// (grammar compilation latency); later calls use the normal timeout.
import { describe, expect, it } from "vitest";
import { callModel, type Transport } from "@/lib/ai/client";
import { deps, okBody } from "../support/ai";

describe("AI-69 first-use schema gets a longer timeout once", () => {
  it("uses the first-call timeout only on the first call of a schema", async () => {
    const seen: number[] = [];
    const transport: Transport = async (req) => {
      seen.push((req.body as { timeoutMs?: number }).timeoutMs ?? -1);
      return { status: 200, headers: {}, body: okBody("end_turn", [{ type: "text", text: "ok" }]) };
    };
    const d = deps(transport, { firstCallTimeoutMs: 60000, defaultTimeoutMs: 15000, seenSchemas: new Set<string>() });
    const req = { tier: "small" as const, messages: [], maxTokens: 128, schemaName: "qx_output" };
    await callModel(req, d);
    await callModel(req, d);
    expect(seen[0]).toBe(60000);
    expect(seen[1]).toBe(15000);
  });
});
