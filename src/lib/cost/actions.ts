/**
 * Founder actions on spending (BP-03d contract rows SETTINGS.cost.cap, SETTINGS.cost.table,
 * BULK.estimate.confirm, BULK.estimate.cancel). State changes go through the one action wrapper
 * (runAction: role check, validation, idempotency, one audit row); reading the meter does not.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext } from "../db/action";
import { estimateBulkRun, type BulkEstimate } from "./estimate";
import { reserveBatchTx } from "./batch";
import { budgetStatus, formatUsd, localDay, roundMicros, type JobKind, type RefusalCode } from "./reservation";

// --- SETTINGS.cost.cap --------------------------------------------------------------------

export const CAP_MAX_USD = 1000;
export const CAP_FIELD_MESSAGE = "Enter a dollar amount from $0.01 to $1,000, like 3 or 5.50.";
const CAP_RE = /^\d{1,4}(\.\d{1,2})?$/;

/** Parse the daily-limit field: whole dollars or dollars and cents, $0.01 to $1,000. */
export function parseCapInput(raw: string): number | null {
  const s = raw.trim().replace(/^\$/, "");
  if (!CAP_RE.test(s)) return null;
  const v = Number(s);
  if (!(v > 0) || v > CAP_MAX_USD) return null;
  return v;
}

export type SetCapResult =
  | { ok: true; capUsd: number; belowSpend: boolean; message: string }
  | { ok: false; code: string; message: string };

export async function setDailyCap(
  db: Db,
  ctx: ActionContext,
  input: { usd: string; nowMs: number; zone: string },
): Promise<SetCapResult> {
  const value = parseCapInput(input.usd);
  const r = await runAction(db, ctx, {
    name: "settings.cost.cap",
    idempotencyId: `cost-cap:${ctx.ws}:${crypto.randomUUID()}`,
    input: value,
    subject: ctx.ws,
    validate: (v) => (v === null ? CAP_FIELD_MESSAGE : true),
    run: async (tx) => {
      await tx.query("update workspaces set cost_cap_usd = $2 where id = $1", [ctx.ws, value]);
      return value;
    },
  });
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  const capUsd = value as number;
  const st = await budgetStatus(db, ctx.ws, { nowMs: input.nowMs, zone: input.zone });
  const belowSpend = st.spentUsd >= capUsd;
  const message = belowSpend
    ? `Saved. That is below what you spent today (${formatUsd(st.spentUsd)}), so research pauses now until the limit resets.`
    : `Saved. Your daily limit is ${formatUsd(capUsd)}.`;
  return { ok: true, capUsd, belowSpend, message };
}

// --- SETTINGS.cost.table ------------------------------------------------------------------

export interface DayCost {
  day: string;
  usd: number;
  /** Cost per meeting; null (shown as a dash) until meetings exist. */
  perMeeting: number | null;
}

/** The last `days` founder-local days, oldest first, each with reserved + settled spend. */
export async function costByDay(db: Db, ws: string, opts: { nowMs: number; zone: string; days: number }): Promise<DayCost[]> {
  const [y, m, d] = localDay(opts.nowMs, opts.zone).split("-").map(Number);
  const days: string[] = [];
  for (let i = opts.days - 1; i >= 0; i--) {
    // Pure calendar arithmetic on the local date (no DST drift); toISOString is UTC-stable.
    days.push(new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(Date.UTC(y, m - 1, d - i)));
  }
  const r = await db.query<{ day: string; s: string }>(
    `select day::text as day,
            sum(case status when 'reserved' then reserved_usd when 'settled' then settled_usd else 0 end) as s
       from cost_ledger where workspace_id = $1 and day >= $2::date and day <= $3::date
      group by day`,
    [ws, days[0], days[days.length - 1]],
  );
  const byDay = new Map(r.rows.map((x) => [x.day, roundMicros(Number(x.s))]));
  return days.map((day) => ({ day, usd: byDay.get(day) ?? 0, perMeeting: null }));
}

// --- BULK.estimate.confirm / BULK.estimate.cancel -----------------------------------------

export async function isFirstBulkRun(db: Db, ws: string): Promise<boolean> {
  const r = await db.query("select 1 from bulk_runs where workspace_id = $1 and status in ('started','done') limit 1", [ws]);
  return r.rows.length === 0;
}

export async function bulkEstimate(db: Db, ws: string, accounts: number): Promise<BulkEstimate> {
  return estimateBulkRun({ accounts, firstRun: await isFirstBulkRun(db, ws) });
}

class BulkRefused extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
  ) {
    super(message);
  }
}

export type StartBulkResult =
  | { ok: true; runId: string; requested: number; accepted: number; usd: number; cappedReason: string | null }
  | { ok: false; code: string; message: string };

/**
 * Start a bulk run after the founder saw its estimate: the first run is capped at 10 accounts,
 * the whole estimate is reserved at once (AI-22), and the run and its item rows are created in
 * the same transaction. Over the cap, nothing is reserved and nothing is created.
 */
export async function startBulkRun(
  db: Db,
  ctx: ActionContext,
  input: { accounts: string[]; nowMs: number; zone: string; kind?: JobKind; idempotencyId?: string },
): Promise<StartBulkResult> {
  const kind = input.kind ?? "research";
  const est = await bulkEstimate(db, ctx.ws, input.accounts.length);
  const chosen = input.accounts.slice(0, est.accepted);
  try {
    const r = await runAction(db, ctx, {
      name: "bulk.start",
      idempotencyId: input.idempotencyId ?? `bulk-start:${ctx.ws}:${crypto.randomUUID()}`,
      input: chosen,
      subject: ctx.ws,
      validate: (v) => (Array.isArray(v) && v.length > 0 ? true : "Choose at least one account."),
      run: async (tx) => {
        // Read "first run" inside the transaction, so two quick Starts can't both record it.
        // (Runs are never deleted, so an estimate made as "not first" can't become first.)
        const prior = await tx.query("select 1 from bulk_runs where workspace_id = $1 and status in ('started','done') limit 1", [ctx.ws]);
        const firstRun = prior.rows.length === 0;
        const run = await tx.query<{ id: string }>(
          `insert into bulk_runs (workspace_id, kind, requested_count, accepted_count, estimate_usd, first_run, capped_reason, status)
           values ($1, $2, $3, $4, $5, $6, $7, 'started') returning id`,
          [ctx.ws, kind, est.requested, est.accepted, roundMicros(est.usd), firstRun, est.cappedReason],
        );
        const runId = run.rows[0].id;
        const res = await reserveBatchTx(tx, {
          ws: ctx.ws,
          kind,
          nowMs: input.nowMs,
          zone: input.zone,
          bulkRunId: runId,
          items: chosen.map((a) => ({ accountRef: a, worstUsd: est.perAccountUsd })),
        });
        if (!res.ok) throw new BulkRefused(res.code, res.message);
        return runId;
      },
    });
    if (!r.ok) return { ok: false, code: r.code, message: r.message };
    return { ok: true, runId: r.data as string, requested: est.requested, accepted: est.accepted, usd: est.usd, cappedReason: est.cappedReason };
  } catch (e) {
    if (e instanceof BulkRefused) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}

/** Cancel on the estimate: closes it; nothing is reserved or written. */
export function cancelBulkEstimate(): { closed: true } {
  return { closed: true };
}
