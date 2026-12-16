/**
 * Watch-list refresher (BP-25, agent 2 at scale, F-S2-17, D582). Runs only in the leader tab
 * while the app is open (JOB-44): oldest-checked first (never-checked first of all), at most
 * WATCH_CATCH_UP_MAX accounts per run, so a long gap with the app closed becomes one bounded
 * catch-up at the next open. Each account reserves its estimate as job kind "research" (stops at
 * 100% of the daily cap, not at 80%) and settles to its real cost on a "watch_refresh" run row,
 * which is what the 2,000-account cost report reads (D581).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { reserve, release, settle } from "../cost/reservation";
import { signalArrived } from "./signals";
import { wakeSnoozed } from "../accounts/snooze";

export const WATCH_CATCH_UP_MAX = 200;
export const WATCH_LIST_DEFAULT = 500;
export const WATCH_LIST_MAX = 2000;
export const WATCH_REFRESH_JOB = "watch_refresh";

export interface WatchRefreshDeps {
  estimateUsd: number;
  refreshAccount(accountId: string): Promise<{ actualUsd: number; newSourceIds: string[] }>;
}

export interface WatchRefreshResult {
  checked: string[];
  stopReason: null | "cost_cap" | "spend_paused";
}

export async function refreshWatchList(db: Db, deps: WatchRefreshDeps, opts: { ws: string; nowMs: number; zone: string }): Promise<WatchRefreshResult> {
  const out: WatchRefreshResult = { checked: [], stopReason: null };
  if (db.readOnly) return out;
  const due = await db.query<{ id: string }>(
    `select id from accounts where workspace_id = $1 and status = 'watch'
      order by watch_checked_at asc nulls first, created_at, id limit $2`,
    [opts.ws, WATCH_CATCH_UP_MAX],
  );
  for (const { id } of due.rows) {
    const r = await reserve(db, { ws: opts.ws, kind: "research", usd: deps.estimateUsd, nowMs: opts.nowMs, zone: opts.zone });
    if (!r.ok) {
      out.stopReason = r.code === "spend_paused" ? "spend_paused" : "cost_cap";
      break;
    }
    let res: Awaited<ReturnType<WatchRefreshDeps["refreshAccount"]>>;
    try {
      res = await deps.refreshAccount(id);
    } catch (e) {
      await release(db, r.ledgerId);
      throw e;
    }
    const runId = crypto.randomUUID();
    await db.writeInfra(`watch.refresh:${r.ledgerId}`, async (tx) => {
      await tx.query(
        `insert into agent_runs (id, workspace_id, job_type, trace_id, model, prompt_version, request_id, status, cost_usd)
         values ($1, $2, $3, $4, 'refresher', 'watch_refresh.v1', $5, 'ok', $6)`,
        [runId, opts.ws, WATCH_REFRESH_JOB, crypto.randomUUID(), `watch:${r.ledgerId}`, Math.max(0, res.actualUsd)],
      );
      await tx.query("update accounts set watch_checked_at = to_timestamp($3 / 1000.0) where id = $1 and workspace_id = $2", [id, opts.ws, opts.nowMs]);
    });
    await settle(db, r.ledgerId, res.actualUsd, { runId });
    for (const sourceId of res.newSourceIds) await signalArrived(db, opts.ws, { accountId: id, sourceId, nowMs: opts.nowMs });
    out.checked.push(id);
  }
  await wakeSnoozed(db, opts.ws, { nowMs: opts.nowMs });
  return out;
}

export interface RefreshCostReport {
  basis: "ledger" | "none";
  runs: number;
  perAccountUsd: number | null;
  totalUsd: number | null;
  text: string;
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What refreshing `accounts` watch accounts costs, from settled refresh runs in the real ledger. */
export async function refreshCostReport(db: Db, ws: string, opts: { accounts: number }): Promise<RefreshCostReport> {
  const r = await db.query<{ runs: number; total: string | null }>(
    `select count(distinct l.run_id)::int as runs, sum(l.settled_usd)::text as total
       from cost_ledger l join agent_runs a on a.id = l.run_id
      where l.workspace_id = $1 and l.status = 'settled' and a.job_type = $2`,
    [ws, WATCH_REFRESH_JOB],
  );
  const runs = r.rows[0]?.runs ?? 0;
  const n = Math.max(0, Math.floor(opts.accounts));
  const count = n.toLocaleString("en-US");
  if (runs === 0) {
    return {
      basis: "none",
      runs: 0,
      perAccountUsd: null,
      totalUsd: null,
      text: `No watch-list refresh has run yet, so there is no real cost to show for ${count} accounts. Run one refresh, then check again.`,
    };
  }
  const perAccountUsd = Number(r.rows[0].total) / runs;
  const totalUsd = perAccountUsd * n;
  return {
    basis: "ledger",
    runs,
    perAccountUsd,
    totalUsd,
    text: `Refreshing ${count} watch-list accounts once costs about ${usd(totalUsd)}, based on ${runs.toLocaleString("en-US")} past refreshes (about $${perAccountUsd.toFixed(3)} each).`,
  };
}

/**
 * One insert-only settings_local row per change (the newest wins): an UPDATE there also writes a
 * trigger audit row, and a change should leave exactly the wrapper's one audit row.
 */
const LIMIT_PREFIX = (ws: string) => `watch_list_limit:${ws}:`;

export async function readWatchListLimit(db: Db, ws: string): Promise<number> {
  const r = await db.query<{ value: { size?: number } }>(
    "select value from settings_local where starts_with(name, $1) order by (value->>'seq')::bigint desc limit 1",
    [LIMIT_PREFIX(ws)],
  );
  const size = r.rows[0]?.value?.size;
  return typeof size === "number" && Number.isInteger(size) && size >= 1 && size <= WATCH_LIST_MAX ? size : WATCH_LIST_DEFAULT;
}

export type SetWatchListLimitResult = ActionResult<{ size: number }> | { ok: false; code: "cost_report_first"; message: string };

export async function setWatchListLimit(
  db: Db,
  ctx: ActionContext,
  input: { size: number; reportSeen: boolean; idempotencyId: string },
): Promise<SetWatchListLimitResult> {
  const valid = Number.isInteger(input.size) && input.size >= 1 && input.size <= WATCH_LIST_MAX;
  if (valid && input.size > WATCH_LIST_DEFAULT && input.reportSeen !== true) {
    return { ok: false, code: "cost_report_first", message: "Look at the refresh cost report before raising the watch list above 500." };
  }
  return runAction(db, ctx, {
    name: "settings.watch_list.limit",
    idempotencyId: input.idempotencyId,
    input,
    validate: () => (valid ? true : `Choose a watch list size from 1 to ${WATCH_LIST_MAX.toLocaleString("en-US")}.`),
    run: async (tx) => {
      await tx.query(
        `insert into settings_local (name, value)
         select $1, jsonb_build_object('size', $2::int, 'seq', count(*)) from settings_local where starts_with(name, $3)`,
        [`${LIMIT_PREFIX(ctx.ws)}${crypto.randomUUID()}`, input.size, LIMIT_PREFIX(ctx.ws)],
      );
      return { size: input.size };
    },
  });
}
