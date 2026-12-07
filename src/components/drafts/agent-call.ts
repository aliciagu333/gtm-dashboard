/**
 * The browser's agent call for BP-07 (writer, reviewer, voice reader): one budgeted model call
 * on the founder's own key (callModelWithBudget reserves it against today's cap, GC-G3), the
 * answer parsed as JSON. In e2e the in-browser fake Anthropic answers (never a live model).
 * An unusable answer comes back as null, which every caller treats as "unknown" / a hold.
 */
import type { Db } from "@/lib/db/open";
import { nowMs } from "@/lib/clock";

export interface AgentRequestLike {
  agent: string;
  tier: "small" | "mid" | "large";
  system: string;
  input: unknown;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function parseJson(text: string | null): unknown {
  if (!text) return null;
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

export async function browserAgentCall(db: Db, ws: string, opts: { e2e: boolean; getKey: () => Promise<string | null> }) {
  const [{ callModelWithBudget }, { founderZone }] = await Promise.all([import("@/lib/cost/guarded"), import("@/lib/app/cost-view")]);
  const transport = opts.e2e
    ? (await import("@/lib/app/fakes-bridge")).fakeAnthropicTransport()
    : (await import("@/lib/ai/transport")).anthropicTransport(opts.getKey);
  return async (req: AgentRequestLike): Promise<unknown> => {
    const res = await callModelWithBudget(
      { tier: req.tier, system: req.system, messages: [{ role: "user", content: JSON.stringify(req.input) }], maxTokens: 2000 },
      { db, ws, kind: "drafting", zone: founderZone(), transport, nowMs, sleep },
    );
    if (res.outcome !== "ok") return null;
    return parseJson(res.text);
  };
}
