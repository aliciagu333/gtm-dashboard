import { describe, it, expect } from "vitest";
import {
  callModel,
  type Transport,
  type CallModelDeps,
} from "@/lib/ai/client";
import { Pacer } from "@/lib/ai/pacer";
import {
  checkRegistry,
  guardResearchStart,
  RetiredModelError,
  MODEL_REGISTRY,
  type ModelSpec,
} from "@/lib/ai/registry";

// A scripted transport: returns the queued HTTP responses in order (CC-36 shapes).
function scripted(responses: Array<{ status: number; headers?: Record<string, string>; body: unknown }>): {
  transport: Transport;
  calls: () => number;
} {
  let i = 0;
  let calls = 0;
  const transport: Transport = async () => {
    calls++;
    const r = responses[Math.min(i, responses.length - 1)];
    i++;
    return { status: r.status, headers: r.headers ?? {}, body: r.body };
  };
  return { transport, calls: () => calls };
}

const nowMs = () => 1_000_000;
const sleep = async () => {};
function deps(transport: Transport, extra: Partial<CallModelDeps> = {}): CallModelDeps {
  return { transport, nowMs, sleep, ...extra };
}

const okBody = (stop: string, content: unknown[], usage = { input_tokens: 10, output_tokens: 5 }) => ({
  id: "msg_x",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content,
  stop_reason: stop,
  stop_sequence: null,
  usage,
});

describe("BP-03a model client records a plain outcome for every non-success stop reason", () => {
  it("a refusal is recorded refused and never treated as success (AI-01)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "each is recorded with a plain outcome and never treated as success"
    const { transport } = scripted([
      { status: 200, body: okBody("refusal", [{ type: "text", text: "" }]) },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("refused");
    expect(r.text).toBeNull();
    expect(r.outcome).not.toBe("ok");
  });

  it("a max_tokens truncation is recorded truncated, never success (AI-03)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "each is recorded with a plain outcome and never treated as success"
    const { transport } = scripted([
      { status: 200, body: okBody("max_tokens", [{ type: "text", text: "half" }]) },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 4 }, deps(transport));
    expect(r.outcome).toBe("truncated");
    expect(r.outcome).not.toBe("ok");
  });

  it("a context-window overflow is recorded truncated, never success (AI-04)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "each is recorded with a plain outcome and never treated as success"
    const { transport } = scripted([
      { status: 200, body: okBody("model_context_window_exceeded", [{ type: "text", text: "x" }]) },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("truncated");
  });

  it("an empty end_turn is recorded empty, never success (AI-06)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "each is recorded with a plain outcome and never treated as success"
    const { transport } = scripted([{ status: 200, body: okBody("end_turn", []) }]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("empty");
    expect(r.errorCode).toBe("empty_response");
    expect(r.outcome).not.toBe("ok");
  });
});

describe("BP-03a retired model guard", () => {
  it("a retired model id makes the app refuse to start research and names the replacement (AI-12)", () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the app refuses to start research and names the model to replace"
    const retired: ModelSpec[] = MODEL_REGISTRY.map((m) =>
      m.tier === "mid" ? { ...m, retiresOn: "2020-01-01T00:00:00.000Z", replacedBy: "claude-sonnet-5-5" } : m,
    );
    // D154: retirement is relative to "now". The HTTP fake clock (1_000_000 ms = 1970) predates
    // the 2020 retirement, so a realistic instant is used for the registry check.
    const retiredNow = Date.parse("2026-12-06T00:00:00.000Z");
    const problems = checkRegistry(retiredNow, retired);
    expect(problems.length).toBeGreaterThan(0);
    expect(() => guardResearchStart(retiredNow, retired)).toThrow(RetiredModelError);
    try {
      guardResearchStart(retiredNow, retired);
    } catch (e) {
      const err = e as RetiredModelError;
      expect(err.problems[0].replaceWith).toBe("claude-sonnet-5-5");
      expect(err.message).toContain("claude-sonnet-5-5");
    }
  });
});

describe("BP-03a rate-limit and overload handling", () => {
  it("429s pause for retry-after and never exceed 3 attempts (AI-20, AI-71)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "requests pause for that time and never exceed 3 attempts"
    const waits: number[] = [];
    const sleptSleep = async (ms: number) => {
      waits.push(ms);
    };
    const { transport, calls } = scripted([
      { status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "slow down" }, http_status: 429, retry_after_seconds: 7 } },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport, { sleep: sleptSleep }));
    expect(r.outcome).toBe("error");
    expect(r.attempts).toBe(3);
    expect(calls()).toBe(3);
    expect(waits.some((w) => w === 7000)).toBe(true);
  });

  it("a 529 storm keeps concurrency at 2 and work resumes (AI-71)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "concurrency stays ≤2 and work resumes"
    let inFlight = 0;
    let peak = 0;
    const pacer = new Pacer({ rpm: 60, concurrency: 2, nowMs, sleep });
    const flaky: Transport = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await Promise.resolve();
      inFlight--;
      return { status: 529, headers: {}, body: { type: "error", error: { type: "overloaded_error", message: "overloaded" }, http_status: 529 } };
    };
    const okOnce: Transport = async () => ({ status: 200, headers: {}, body: okBody("end_turn", [{ type: "text", text: "ok" }]) });
    // 6 concurrent calls against an overloaded endpoint, all sharing one pacer.
    const storm = await Promise.all(
      Array.from({ length: 6 }, () => callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(flaky, { pacer }))),
    );
    expect(peak).toBeLessThanOrEqual(2);
    expect(storm.every((r) => r.outcome === "error")).toBe(true);
    // Work resumes once the endpoint recovers.
    const resumed = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(okOnce, { pacer }));
    expect(resumed.outcome).toBe("ok");
  });
});

describe("BP-03a key failure handling (AI-72)", () => {
  it("a 401 pauses research with the right plain message and nothing else breaks", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "research pauses with the right plain message and nothing else breaks"
    const { transport } = scripted([
      { status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" }, http_status: 401 } },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("auth");
    expect(r.message).toBe("This key didn't work");
    expect(r.attempts).toBe(1); // auth errors are not retried
  });

  it("a no-credit error shows the plain credit message (AI-72)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "research pauses with the right plain message and nothing else breaks"
    const { transport } = scripted([
      { status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the API." }, http_status: 400 } },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.errorCode).toBe("no_credit");
    expect(r.message).toBe("Your Anthropic account has no credit left");
  });
});
