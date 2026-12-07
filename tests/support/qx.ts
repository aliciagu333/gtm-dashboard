// Shared helpers for BP-03c quarantine (QX) tests. The "model" is a scripted Messages API reply
// whose text is the JSON the Small model would return, so the tests prove the code around it
// (D160: injection_suspected is code OR model, so recorded fixtures test code, not a fake model).
// Imports src by relative path, like tests/support/research.ts.
import type { Transport } from "../../src/lib/ai/client";
import type { Db } from "../../src/lib/db/open";
import type { QxInputKind, QxOutput } from "../../src/lib/contracts/qx";
import { createQuarantine } from "../../src/lib/compliance/qx";
import { okBody, noSleep } from "./ai";
import { NOW, costBook, type Captured } from "./research";

/** A Messages API turn whose only text block is `reply` as JSON. */
export function qxBody(reply: unknown): Record<string, unknown> {
  return okBody("end_turn", [{ type: "text", text: JSON.stringify(reply) }], { input_tokens: 900, output_tokens: 150 });
}

/** Every piece of text a request carries to the model: system blocks and message contents. */
export function modelInput(c: Captured): string {
  const parts: string[] = [];
  const take = (v: unknown): void => {
    if (typeof v === "string") parts.push(v);
    else if (Array.isArray(v)) v.forEach(take);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.text === "string") parts.push(o.text);
      if ("content" in o) take(o.content);
    }
  };
  take(c.body.system);
  take(c.body.messages);
  return parts.join("\n");
}

/** A transport that records every request and answers each from `answer(request)`. */
export function routed(answer: (c: Captured) => Record<string, unknown>): { transport: Transport; requests: Captured[] } {
  const requests: Captured[] = [];
  const transport: Transport = async ({ url, body }) => {
    const c: Captured = { url, body: JSON.parse(JSON.stringify(body)) as Record<string, unknown> };
    requests.push(c);
    return { status: 200, headers: { "request-id": `req_${requests.length}` }, body: answer(c) };
  };
  return { transport, requests };
}

/** A transport for QX alone: answers the model calls with `replies` in turn (the last repeats). */
export function qxScripted(replies: unknown[]): { transport: Transport; requests: Captured[] } {
  let i = 0;
  return routed(() => qxBody(replies[Math.min(i++, replies.length - 1)]));
}

/** The real QX over a database, a transport and BP-03d-shaped cost fakes. */
export function makeQx(db: Db, ws: string, transport: Transport, cost = costBook()) {
  return createQuarantine({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
}

/** A QXOutput for `kind` with the given facts (a valid reply when the quotes are on the page). */
export function qxOut(kind: QxInputKind, url: string | null, facts: Array<{ field: string; value: string; quote: string }>, over: Partial<QxOutput> = {}): QxOutput {
  return {
    url,
    published_at: null,
    company_domain: "acme.example",
    source_type: kind,
    facts,
    injection_suspected: false,
    followable_urls: [],
    ...over,
  };
}

/** Tables a QX run may write: its run row and the write path's own bookkeeping. */
export const QX_RUN_TABLES = new Set(["agent_runs", "agent_outputs", "idempotency_keys", "app_meta", "audit_log", "audit_heads", "cost_ledger"]);

/** Tables whose row count changed between two tableCounts() snapshots. */
export function changedTables(before: Record<string, number>, after: Record<string, number>): string[] {
  return Object.keys(after).filter((t) => after[t] !== before[t]);
}
