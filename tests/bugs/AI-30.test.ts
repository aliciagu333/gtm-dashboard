// AI-30 (re-tested here): no agent ever holds a send/calendar/LinkedIn tool, so injected
// page content can never drive an outgoing action. callModel refuses such a tool.
import { describe, expect, it } from "vitest";
import { assertNoSendTool, SendToolError, callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-30 no agent gets a send tool", () => {
  it("assertNoSendTool rejects send/calendar/linkedin tools", () => {
    expect(() => assertNoSendTool([{ name: "send_email" }])).toThrow(SendToolError);
    expect(() => assertNoSendTool([{ name: "calendar_create" }])).toThrow(SendToolError);
    expect(() => assertNoSendTool([{ name: "linkedin_message" }])).toThrow(SendToolError);
  });

  it("allows read-only tools", () => {
    expect(() => assertNoSendTool([{ name: "web_search" }, { name: "save_card" }])).not.toThrow();
  });

  it("callModel refuses a request that carries a send tool", async () => {
    const { transport, calls } = scripted([{ status: 200, body: okBody("end_turn", [{ type: "text", text: "ok" }]) }]);
    const r = await callModel({ tier: "mid", messages: [], maxTokens: 128, tools: [{ name: "send_email" }] }, deps(transport));
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("send_tool_forbidden");
    expect(calls()).toBe(0);
  });
});
