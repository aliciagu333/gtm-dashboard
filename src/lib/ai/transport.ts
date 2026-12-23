/**
 * The real browser-direct Anthropic transport (FOUNDATION_ZERO_COST, AGENTS §1). It POSTs to
 * api.anthropic.com from the founder's own browser with their own key and the CORS opt-in
 * header that callModel supplies — so the request, the key and the response never touch any
 * server of ours ($0, D118). In e2e the fake transport is used instead (no network, no key).
 */
import type { Transport } from "./client";
import { specForId } from "./registry";

/**
 * The body the Messages API accepts (D266). callModel also carries two fields of our own
 * (schema_name for the fakes, timeoutMs for the timer); the API refuses unknown fields, so they
 * stop here. Current models think by default and thinking counts against max_tokens, which would
 * cut off our short answers (400-2,000 tokens), so it is off where the model allows, else low.
 */
export function toWireBody(body: Record<string, unknown>): Record<string, unknown> {
  const wire = { ...body };
  delete wire.schema_name;
  delete wire.timeoutMs;
  if (wire.max_tokens === undefined) return wire; // count_tokens
  const tier = specForId(String(wire.model))?.tier;
  if (tier === "small") wire.thinking = { type: "disabled" };
  else if (tier === "mid") wire.thinking = { type: "between_tools" };
  else if (tier === "large") wire.output_config = { effort: "low" };
  return wire;
}

export function anthropicTransport(getKey: () => Promise<string | null> | string | null): Transport {
  return async ({ url, headers, body }) => {
    const key = await getKey();
    const res = await fetch(url, {
      method: "POST",
      headers: { ...headers, "x-api-key": key ?? "" },
      body: JSON.stringify(toWireBody(body)),
      signal: typeof body.timeoutMs === "number" ? AbortSignal.timeout(body.timeoutMs) : undefined,
    });
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
    const respHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeaders[k] = v;
    });
    return { status: res.status, headers: respHeaders, body: parsed };
  };
}
