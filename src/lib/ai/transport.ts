/**
 * The real browser-direct Anthropic transport (FOUNDATION_ZERO_COST, AGENTS §1). It POSTs to
 * api.anthropic.com from the founder's own browser with their own key and the CORS opt-in
 * header that callModel supplies — so the request, the key and the response never touch any
 * server of ours ($0, D118). In e2e the fake transport is used instead (no network, no key).
 */
import type { Transport } from "./client";

export function anthropicTransport(getKey: () => Promise<string | null> | string | null): Transport {
  return async ({ url, headers, body }) => {
    const key = await getKey();
    const res = await fetch(url, {
      method: "POST",
      headers: { ...headers, "x-api-key": key ?? "" },
      body: JSON.stringify(body),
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
