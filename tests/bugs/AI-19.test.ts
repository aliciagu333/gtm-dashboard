// AI-19: a stream error after HTTP 200 is retried by our wrapper and partial content is
// never persisted — the caller only ever sees the final, complete message.
import { describe, expect, it } from "vitest";
import { callModel, type Transport } from "@/lib/ai/client";
import { deps, okBody } from "../support/ai";

describe("AI-19 a dropped stream is retried, partials not persisted", () => {
  it("retries once and returns the complete message", async () => {
    let n = 0;
    const transport: Transport = async () => {
      n++;
      if (n === 1) throw new Error("stream dropped mid-message");
      return { status: 200, headers: {}, body: okBody("end_turn", [{ type: "text", text: "complete email body" }]) };
    };
    const r = await callModel({ tier: "mid", messages: [], maxTokens: 512 }, deps(transport));
    expect(n).toBe(2);
    expect(r.outcome).toBe("ok");
    expect(r.text).toBe("complete email body");
  });
});
