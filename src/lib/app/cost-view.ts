/**
 * Settings -> Cost wiring (client-only, BP-03d). Loads the meter, the per-day costs and the job
 * health line for the screen, and (e2e only, when Playwright set window.__GTM_E2E__) seeds
 * spend and heartbeats through the real reserve/settle and heartbeat paths, and exposes a
 * read-only query hook so an e2e can assert the database as well as the screen.
 */
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "./fakes-bridge";
import { budgetStatus, reserve, settle } from "@/lib/cost/reservation";
import { costByDay } from "@/lib/cost/actions";
import { beat, healthLine, healthWord } from "@/lib/jobs/health";
import type { CostView } from "@/components/ds/CostPanel";

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

/** The founder's time zone (the cap resets at their local midnight). */
export function founderZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export async function loadCostView(db: Db, ws: string, nowMs: number, zone: string): Promise<CostView> {
  const st = await budgetStatus(db, ws, { nowMs, zone });
  const days = await costByDay(db, ws, { nowMs, zone, days: 7 });
  const health = await healthLine(db, ws, nowMs);
  return {
    capUsd: st.capUsd,
    spentUsd: st.spentUsd,
    message: st.message,
    days: days.map((d) => ({ day: d.day, usd: d.usd })),
    health: health.map((h) => ({ kind: h.kind, word: healthWord(h.state), label: h.label })),
  };
}

async function spendAt(db: Db, ws: string, usd: number, atMs: number, zone: string): Promise<void> {
  const r = await reserve(db, { ws, kind: "research", usd, nowMs: atMs, zone });
  if (r.ok) await settle(db, r.ledgerId, usd);
}

/** e2e only: seed spend and heartbeats as the real code paths would record them. */
export async function seedCostForE2E(db: Db, ws: string, cfg: E2EConfig, nowMs: number, zone: string): Promise<void> {
  if (cfg.seedCost === "runs") {
    await spendAt(db, ws, 0.25, nowMs - DAY_MS, zone);
    await spendAt(db, ws, 0.4, nowMs, zone);
  } else if (cfg.seedCost === "spent_two") {
    await spendAt(db, ws, 2, nowMs, zone);
  } else if (cfg.seedCost === "at_cap") {
    await spendAt(db, ws, 3, nowMs, zone);
  }
  if (cfg.seedHeartbeat === "stale") {
    await beat(db, { ws, kind: "reply_check", periodMs: 5 * MIN_MS, nowMs: nowMs - 11 * MIN_MS });
  }
}

/** e2e only: a read-only query hook for database assertions (never set in production). */
export function exposeTestDb(db: Db): void {
  (window as unknown as { __GTM_TEST_DB__?: unknown }).__GTM_TEST_DB__ = {
    query: async (sql: string, params: unknown[] = []) => {
      if (!/^\s*select\b/i.test(sql)) throw new Error("the e2e database hook is read-only");
      // Read after any button's database work has finished (BP-12b), never in the middle of it.
      await (await import("./ui-pending")).uiActionsIdle();
      return (await db.query(sql, params)).rows;
    },
  };
}
