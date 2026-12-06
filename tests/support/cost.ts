// Shared helpers for BP-03d cost tests (tests/bugs, tests/acceptance under vitest). Imports src
// by relative path so it loads the same way as tests/support/db.ts. Every instant is a fixed
// number (CC-25: no Date.now in tests).
import type { Db } from "./db";
import type { Transport } from "../../src/lib/ai/client";

/** 2026-12-07 15:00 UTC — a fixed, realistic instant (D154: never 1970 for date logic). */
export const T0 = Date.parse("2026-12-07T15:00:00Z");
export const ZONE = "UTC";
export const MIN = 60_000;

export async function wsId(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

/** A transport that answers every call with the same 200 body and counts calls. */
export function fixedTransport(body: Record<string, unknown>, opts: { delayTicks?: number } = {}): {
  transport: Transport;
  calls: () => number;
} {
  let n = 0;
  const transport: Transport = async () => {
    n++;
    for (let i = 0; i < (opts.delayTicks ?? 0); i++) await Promise.resolve();
    return { status: 200, headers: { "request-id": `req_${n}` }, body };
  };
  return { transport, calls: () => n };
}

/** A transport that answers with an error status/body and counts calls. */
export function errorTransport(status: number, body: unknown, headers: Record<string, string> = {}): {
  transport: Transport;
  calls: () => number;
} {
  let n = 0;
  const transport: Transport = async () => {
    n++;
    return { status, headers, body };
  };
  return { transport, calls: () => n };
}

export function message(model: string, usage: Record<string, unknown>, text = "ok"): Record<string, unknown> {
  return {
    id: "msg_cost",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage,
  };
}

/** Sum of today's ledger (reserved + settled) straight from the table, for db assertions. */
export async function ledgerTotal(db: Db, ws: string): Promise<number> {
  const r = await db.query<{ s: string | null }>(
    `select coalesce(sum(case status when 'reserved' then reserved_usd when 'settled' then settled_usd else 0 end), 0) as s
       from cost_ledger where workspace_id = $1`,
    [ws],
  );
  return Number(r.rows[0].s ?? 0);
}

/** Set the daily cap through the real audited action (SETTINGS.cost.cap), as the Owner. */
export async function capTo(db: Db, ws: string, usd: number): Promise<void> {
  const { setDailyCap } = await import("../../src/lib/cost/actions");
  const r = await setDailyCap(db, { role: "owner", ws, actorId: null }, { usd: String(usd), nowMs: T0, zone: ZONE });
  if (!r.ok) throw new Error(`setDailyCap failed: ${r.message}`);
}
