// Shared helpers for BP-03a model-client tests (tests/bugs, tests/acceptance under vitest).
// Imports src by relative path so it loads the same way as tests/support/db.ts.
import type { Transport, CallModelDeps } from "../../src/lib/ai/client";

export const NOW = 1_000_000;
export const noSleep = async (_ms?: number): Promise<void> => {};

/** A scripted transport that returns the queued HTTP responses in order. */
export function scripted(responses: Array<{ status: number; headers?: Record<string, string>; body: unknown }>): {
  transport: Transport;
  calls: () => number;
} {
  let i = 0;
  let n = 0;
  const transport: Transport = async () => {
    n++;
    const r = responses[Math.min(i, responses.length - 1)];
    i++;
    return { status: r.status, headers: r.headers ?? {}, body: r.body };
  };
  return { transport, calls: () => n };
}

export function okBody(
  stop: string,
  content: unknown[],
  // D155: widened from Record<string, number> so a call site may pass a usage object where a
  // cache field is optionally absent (AI-26's two-call shape) without a TS union error.
  usage: Record<string, number | undefined> = { input_tokens: 10, output_tokens: 5 },
  model = "claude-haiku-5-5",
): Record<string, unknown> {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage,
  };
}

export function deps(transport: Transport, extra: Partial<CallModelDeps> = {}): CallModelDeps {
  return { transport, nowMs: () => NOW, sleep: noSleep, ...extra };
}
