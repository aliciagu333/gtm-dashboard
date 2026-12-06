// AI-05: a pause_turn is resumed (bounded loop) by resending the assistant content; a
// pause_turn then end_turn makes 2 calls and the final content is used.
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-05 pause_turn is continued", () => {
  it("makes 2 calls and uses the final end_turn content", async () => {
    const { transport, calls } = scripted([
      { status: 200, body: { ...okBody("pause_turn", [{ type: "server_tool_use", id: "srv_1", name: "web_search", input: {} }]), container: { id: "ctr_1" } } },
      { status: 200, body: okBody("end_turn", [{ type: "text", text: "final answer" }]) },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 256 }, deps(transport));
    expect(calls()).toBe(2);
    expect(r.outcome).toBe("ok");
    expect(r.text).toBe("final answer");
  });
});
