// D152 (owner-approved 2026-12-06): mutation coverage for the model client (src/lib/ai/client.ts),
// now in the Stryker safety core. Each test pins one observable behaviour of callModel's wire
// request or result mapping, so a silently changed header, body field or branch fails a test.
import { describe, it, expect } from "vitest";
import {
  callModel,
  assertNoSendTool,
  selectTextBlock,
  buildCachedPrefix,
  SendToolError,
  CORS_HEADER,
  PAUSE_TURN_LIMIT,
  type Transport,
} from "@/lib/ai/client";
import { MODEL_REGISTRY, type ModelSpec } from "@/lib/ai/registry";
import { Pacer } from "@/lib/ai/pacer";
import { okBody, deps } from "../support/ai";

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

/** A transport that records every request and replies from a queue. */
function recording(responses: Array<{ status: number | null; headers?: Record<string, string>; body: unknown } | Error>) {
  const sent: Sent[] = [];
  let i = 0;
  const transport: Transport = async (req) => {
    sent.push({ url: req.url, headers: { ...req.headers }, body: JSON.parse(JSON.stringify(req.body)) });
    const r = responses[Math.min(i, responses.length - 1)];
    i++;
    if (r instanceof Error) throw r;
    return { status: r.status, headers: r.headers ?? {}, body: r.body };
  };
  return { transport, sent };
}

const text = (t: string) => ({ type: "text", text: t });
const base = { tier: "small" as const, messages: [{ role: "user", content: "hi" }], maxTokens: 100 };

describe("SendToolError and assertNoSendTool (AI-30)", () => {
  it("names the refused tool in a plain message and error name", () => {
    const e = new SendToolError("send_email");
    expect(e.name).toBe("SendToolError");
    expect(e.message).toBe('No agent may hold a send tool; refused "send_email" (AI-30).');
    expect(e.toolName).toBe("send_email");
  });
  it("accepts undefined and safe tools, refuses any send-like tool", () => {
    expect(() => assertNoSendTool(undefined)).not.toThrow();
    expect(() => assertNoSendTool([{ name: "web_search" }])).not.toThrow();
    expect(() => assertNoSendTool([{ name: "web_search" }, { name: "schedule_meeting" }])).toThrow(SendToolError);
  });
  it("callModel returns send_tool_forbidden with the message and sends nothing", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    const r = await callModel({ ...base, tools: [{ name: "linkedin_invite" }] }, deps(transport));
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("send_tool_forbidden");
    expect(r.message).toContain("linkedin_invite");
    expect(sent).toHaveLength(0);
  });
});

describe("selectTextBlock (AI-07)", () => {
  it("skips non-objects and non-text blocks", () => {
    expect(selectTextBlock([null, "text", { type: "tool_use" }, text("a")])).toEqual(text("a"));
    expect(selectTextBlock([{ type: "tool_use", text: "no" }])).toBeNull();
    expect(selectTextBlock(["text"])).toBeNull();
    expect(selectTextBlock([])).toBeNull();
  });
});

describe("buildCachedPrefix (AI-26)", () => {
  it("puts system then rubric, cache breakpoint on the last block", () => {
    const p = buildCachedPrefix({ system: "S", rubric: "R" });
    expect(p.system).toEqual([{ type: "text", text: "S" }, { type: "text", text: "R", cache_control: { type: "ephemeral" } }]);
    expect(p.tools).toEqual([]);
  });
  it("omits absent parts", () => {
    expect(buildCachedPrefix({}).system).toEqual([]);
    expect(buildCachedPrefix({ system: "S" }).system).toEqual([{ type: "text", text: "S", cache_control: { type: "ephemeral" } }]);
    expect(buildCachedPrefix({ rubric: "R" }).system).toEqual([{ type: "text", text: "R", cache_control: { type: "ephemeral" } }]);
    expect(buildCachedPrefix({ tools: [{ name: "t" }] }).tools).toEqual([{ name: "t" }]);
  });
});

describe("callModel wire request", () => {
  it("posts to the Messages API with the version and browser-direct headers", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    await callModel(base, deps(transport));
    expect(CORS_HEADER).toBe("anthropic-dangerous-direct-browser-access");
    expect(sent[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent[0].headers).toEqual({
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    });
  });
  it("sends only the fields that are set", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    await callModel(base, deps(transport));
    expect(sent[0].body).toEqual({ model: "claude-haiku-5-5", max_tokens: 100, messages: base.messages });
  });
  it("sends system, tools, container, schema name and timeout when set", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    await callModel(
      { ...base, system: "S", tools: [{ name: "web_search" }], containerId: "c1", schemaName: "sch" },
      deps(transport, { defaultTimeoutMs: 1000 }),
    );
    expect(sent[0].body).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 100,
      messages: base.messages,
      system: [{ type: "text", text: "S", cache_control: { type: "ephemeral" } }],
      tools: [{ name: "web_search" }],
      container: { id: "c1" },
      schema_name: "sch",
      timeoutMs: 1000,
    });
  });
  it("gives a new schema the first-call timeout once, then the default (AI-69)", async () => {
    const seen = new Set<string>();
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    const d = deps(transport, { seenSchemas: seen, firstCallTimeoutMs: 9000, defaultTimeoutMs: 1000 });
    await callModel({ ...base, schemaName: "a" }, d);
    await callModel({ ...base, schemaName: "a" }, d);
    await callModel({ ...base }, d);
    expect(sent.map((s) => s.body.timeoutMs)).toEqual([9000, 1000, 1000]);
    expect([...seen]).toEqual(["a"]);
  });
  it("without seenSchemas keeps the default timeout", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    await callModel({ ...base, schemaName: "a" }, deps(transport, { firstCallTimeoutMs: 9000, defaultTimeoutMs: 1000 }));
    expect(sent[0].body.timeoutMs).toBe(1000);
  });
  it("does not mutate the caller's messages", async () => {
    const msgs = [{ role: "user", content: "hi" }];
    const { transport } = recording([
      { status: 200, body: { ...okBody("pause_turn", [text("p")]) } },
      { status: 200, body: okBody("end_turn", [text("x")]) },
    ]);
    await callModel({ ...base, messages: msgs }, deps(transport));
    expect(msgs).toEqual([{ role: "user", content: "hi" }]);
  });
  it("routes through the pacer when given", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    let ran = 0;
    const pacer = { run: <T>(fn: () => Promise<T>) => { ran++; return fn(); } } as unknown as Pacer;
    const r = await callModel(base, deps(transport, { pacer }));
    expect(ran).toBe(1);
    expect(sent).toHaveLength(1);
    expect(r.outcome).toBe("ok");
  });
});

describe("callModel guards and errors", () => {
  it("refuses a retired model with its message and sends nothing (AI-12)", async () => {
    const reg: ModelSpec[] = MODEL_REGISTRY.map((m) =>
      m.tier === "small" ? { ...m, retiresOn: "1970-01-01", replacedBy: "claude-haiku-9" } : m,
    );
    const { transport, sent } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    const r = await callModel(base, deps(transport, { registry: reg, nowMs: () => Date.parse("2026-12-06T00:00:00Z") }));
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("retired_model");
    expect(r.message).toMatch(/claude-haiku-5-5 is retired/);
    expect(r.model).toBe("claude-haiku-5-5");
    expect(sent).toHaveLength(0);
  });
  it("a problem on another tier does not block this tier", async () => {
    const reg: ModelSpec[] = MODEL_REGISTRY.map((m) => (m.tier === "large" ? { ...m, retiresOn: "1970-01-01" } : m));
    const { transport } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    const r = await callModel(base, deps(transport, { registry: reg, nowMs: () => Date.parse("2026-12-06T00:00:00Z") }));
    expect(r.outcome).toBe("ok");
  });
  it("uses the given registry for the model id", async () => {
    const reg: ModelSpec[] = MODEL_REGISTRY.map((m) => (m.tier === "small" ? { ...m, id: "claude-haiku-test-1" } : m));
    const { transport, sent } = recording([{ status: 200, body: { ...okBody("end_turn", [text("x")]), model: undefined } }]);
    const r = await callModel(base, deps(transport, { registry: reg }));
    expect(sent[0].body.model).toBe("claude-haiku-test-1");
    expect(r.model).toBe("claude-haiku-test-1");
  });
  it("a non-retryable error returns its kind and message with a clean base result", async () => {
    const { transport } = recording([{ status: 401, body: { error: { message: "bad" } } }]);
    const r = await callModel(base, deps(transport));
    expect(r).toMatchObject({
      outcome: "error",
      errorCode: "auth",
      message: "This key didn't work",
      attempts: 1,
      text: null,
      blocks: [],
      stopReason: null,
      toolUseDropped: false,
      tokenRetries: 0,
      costUsd: 0,
      requestId: null,
    });
  });
  it("a thrown transport error is a retryable network failure", async () => {
    const { transport, sent } = recording([new Error("reset"), new Error("reset")]);
    const r = await callModel(base, deps(transport, { maxAttempts: 2 }));
    expect(sent).toHaveLength(2);
    expect(r.errorCode).toBe("network");
    expect(r.message).toBe("The connection dropped. Retrying.");
    expect(r.attempts).toBe(2);
  });
  it("with no attempt made, falls back to a plain network failure", async () => {
    const { transport } = recording([{ status: 200, body: okBody("end_turn", [text("x")]) }]);
    const r = await callModel(base, deps(transport, { maxAttempts: 0 }));
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("network");
    expect(r.message).toBe("The request failed.");
  });
});

describe("callModel result mapping", () => {
  it("reads request id from request-id, then x-request-id, then the message id", async () => {
    const run = async (headers: Record<string, string>, id: unknown) => {
      const { transport } = recording([{ status: 200, headers, body: { ...okBody("end_turn", [text("x")]), id } }]);
      return (await callModel(base, deps(transport))).requestId;
    };
    expect(await run({ "request-id": "a", "x-request-id": "b" }, "c")).toBe("a");
    expect(await run({ "x-request-id": "b" }, "c")).toBe("b");
    expect(await run({}, "c")).toBe("c");
    expect(await run({}, 42)).toBeNull();
  });
  it("tolerates a missing body, content and usage", async () => {
    const { transport } = recording([{ status: 200, body: null }]);
    const r = await callModel(base, deps(transport));
    expect(r.outcome).toBe("empty");
    expect(r.blocks).toEqual([]);
    expect(r.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
    expect(r.stopReason).toBeNull();
    expect(r.model).toBe("claude-haiku-5-5");
  });
  it("non-array content is treated as empty", async () => {
    const { transport } = recording([{ status: 200, body: { ...okBody("end_turn", []), content: "x", usage: "n/a" } }]);
    const r = await callModel(base, deps(transport));
    expect(r.blocks).toEqual([]);
    expect(r.outcome).toBe("empty");
    expect(r.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
  });
  it("normalises usage numbers and keeps extra fields", async () => {
    const { transport } = recording([
      { status: 200, body: okBody("end_turn", [text("x")], { input_tokens: 7, cache_read_input_tokens: 3 }) },
    ]);
    const r = await callModel(base, deps(transport));
    expect(r.usage).toEqual({ input_tokens: 7, output_tokens: 0, cache_read_input_tokens: 3 });
    expect(r.stopReason).toBe("end_turn");
    expect(r.costUsd).toBeGreaterThan(0);
  });
  it("ok returns the text block's text, never content[0]", async () => {
    const { transport } = recording([{ status: 200, body: okBody("end_turn", [{ type: "thinking" }, text("answer")]) }]);
    const r = await callModel(base, deps(transport));
    expect(r).toMatchObject({ outcome: "ok", text: "answer", errorCode: null, message: null, toolUseDropped: false });
  });
  it("blank text on end_turn is empty; tool_use with no text is ok", async () => {
    const blank = recording([{ status: 200, body: okBody("end_turn", [text("  ")]) }]);
    const r1 = await callModel(base, deps(blank.transport));
    expect(r1).toMatchObject({ outcome: "empty", errorCode: "empty_response", text: null });
    const tool = recording([{ status: 200, body: okBody("tool_use", [{ type: "tool_use", name: "web_search" }]) }]);
    const r2 = await callModel(base, deps(tool.transport));
    expect(r2).toMatchObject({ outcome: "ok", text: null, errorCode: null });
  });
  it("refusal without details gets a plain refusal detail", async () => {
    const { transport } = recording([{ status: 200, body: okBody("refusal", [text("no")]) }]);
    const r = await callModel(base, deps(transport));
    expect(r.outcome).toBe("refused");
    expect(r.text).toBeNull();
    expect(r.stopDetails).toEqual({ type: "refusal", category: null });
  });
  it("refusal with details keeps them, defaulting category to null", async () => {
    const { transport } = recording([
      { status: 200, body: { ...okBody("refusal", []), stop_details: { type: "refusal", explanation: "why" } } },
    ]);
    const r = await callModel(base, deps(transport));
    expect(r.stopDetails).toEqual({ type: "refusal", category: null, explanation: "why" });
  });
});

describe("callModel continuation and retries", () => {
  it("pause_turn continues with the assistant content and the returned container", async () => {
    const { transport, sent } = recording([
      { status: 200, body: { ...okBody("pause_turn", [text("p")]), container: { id: "ctr" } } },
      { status: 200, body: okBody("end_turn", [text("done")]) },
    ]);
    const r = await callModel(base, deps(transport));
    expect(r.text).toBe("done");
    expect(sent).toHaveLength(2);
    expect(sent[1].body.messages).toEqual([...base.messages, { role: "assistant", content: [text("p")] }]);
    expect(sent[1].body.container).toEqual({ id: "ctr" });
    expect(sent[0].body.container).toBeUndefined();
  });
  it("pause_turn without a container keeps the original container", async () => {
    const { transport, sent } = recording([
      { status: 200, body: okBody("pause_turn", [text("p")]) },
      { status: 200, body: okBody("end_turn", [text("done")]) },
    ]);
    await callModel({ ...base, containerId: "orig" }, deps(transport));
    expect(sent[1].body.container).toEqual({ id: "orig" });
  });
  it("stops after exactly PAUSE_TURN_LIMIT continuations (AI-05)", async () => {
    const { transport, sent } = recording([{ status: 200, body: okBody("pause_turn", [text("p")]) }]);
    const r = await callModel(base, deps(transport));
    expect(PAUSE_TURN_LIMIT).toBe(5);
    expect(sent).toHaveLength(PAUSE_TURN_LIMIT + 1);
    expect(r).toMatchObject({ outcome: "error", errorCode: "pause_limit", message: "The model paused too many times." });
  });
  it("max_tokens retries once at double the tokens, capped", async () => {
    const a = recording([
      { status: 200, body: okBody("max_tokens", [text("part")]) },
      { status: 200, body: okBody("end_turn", [text("full")]) },
    ]);
    const r = await callModel(base, deps(a.transport));
    expect(a.sent.map((s) => s.body.max_tokens)).toEqual([100, 200]);
    expect(r).toMatchObject({ outcome: "ok", tokenRetries: 1 });
    const b = recording([
      { status: 200, body: okBody("max_tokens", [text("part")]) },
      { status: 200, body: okBody("end_turn", [text("full")]) },
    ]);
    await callModel(base, deps(b.transport, { maxTokensCap: 150 }));
    expect(b.sent.map((s) => s.body.max_tokens)).toEqual([100, 150]);
  });
  it("a second max_tokens is truncated and flags a dropped trailing tool_use", async () => {
    const { transport } = recording([{ status: 200, body: okBody("max_tokens", [text("a"), { type: "tool_use" }]) }]);
    const r = await callModel(base, deps(transport));
    expect(r).toMatchObject({ outcome: "truncated", tokenRetries: 1, toolUseDropped: true });
    const t2 = recording([{ status: 200, body: okBody("max_tokens", [{ type: "tool_use" }, text("a")]) }]);
    expect((await callModel(base, deps(t2.transport))).toolUseDropped).toBe(false);
    const t3 = recording([{ status: 200, body: okBody("max_tokens", []) }]);
    expect((await callModel(base, deps(t3.transport))).toolUseDropped).toBe(false);
  });
  it("context-window overflow is truncated without a retry", async () => {
    const { transport, sent } = recording([
      { status: 200, body: okBody("model_context_window_exceeded", [{ type: "tool_use" }]) },
    ]);
    const r = await callModel(base, deps(transport));
    expect(sent).toHaveLength(1);
    expect(r).toMatchObject({ outcome: "truncated", toolUseDropped: true, tokenRetries: 0 });
  });
  it("an error after a token retry reports tokenRetries", async () => {
    const { transport } = recording([
      { status: 200, body: okBody("max_tokens", [text("part")]) },
      { status: 400, body: { error: { message: "nope" } } },
    ]);
    const r = await callModel(base, deps(transport));
    expect(r).toMatchObject({ outcome: "error", errorCode: "bad_request", message: "nope", tokenRetries: 1, attempts: 1 });
  });
});
