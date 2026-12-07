/**
 * The founder's daily AI spending cap (BP-03d, GC-G3, F-S9-02, bugs AI-15/16/21/22). It is the
 * founder's own money, so the cap is checked BEFORE every call: a call (or a whole batch)
 * reserves its worst-case cost in one atomic statement that only inserts when today's reserved +
 * settled spend plus the new amount stays within the limit for its job kind. After the call the
 * reservation is settled to the real cost from the usage fields (or released when nothing was
 * billed). Two calls racing for the last cent cannot both pass: the check and the insert are
 * one statement inside one transaction, and the database runs one transaction at a time.
 *
 * Limits by job kind (AGENTS §5): discovery stops at 80% of the cap; research and drafting stop
 * at 100%; reply triage, opt-outs and meeting kits never stop. The day is the founder's local
 * calendar day and the cap resets at their local midnight. A spend-limit error from Anthropic
 * itself (AI-15/16) pauses the stoppable kinds for the rest of the day.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { Job } from "../jobs/queue";
import { PRICE_TABLE_VERSION } from "./prices";
import { SPEND_LIMIT_MESSAGE } from "../ai/errors";

export type JobKind = "discovery" | "research" | "drafting" | "triage" | "optout" | "meeting_kit";
export const JOB_KINDS: readonly JobKind[] = ["discovery", "research", "drafting", "triage", "optout", "meeting_kit"];

/** Default daily cap: about the Max 5x monthly API credit spread over a month (our rule). */
export const DEFAULT_CAP_USD = 3;
export const DISCOVERY_STOP_FRACTION = 0.8;

/** The share of the cap a kind may spend up to; null = never stopped by the cap. */
export function capFraction(kind: JobKind): number | null {
  if (kind === "discovery") return DISCOVERY_STOP_FRACTION;
  if (kind === "research" || kind === "drafting") return 1;
  return null;
}

export function isJobKind(k: string): k is JobKind {
  return (JOB_KINDS as readonly string[]).includes(k);
}

// --- money and local days -------------------------------------------------------------------

/** Round up to the micro-dollar, so a reservation never under-holds. */
export function ceilMicros(usd: number): number {
  const micros = Math.round(usd * 1e9) / 1e3; // kill float noise below a nano-dollar
  return Math.ceil(micros) / 1e6;
}

export function roundMicros(usd: number): number {
  return Math.round(usd * 1e6) / 1e6;
}

export function formatUsd(usd: number): string {
  return `$${(Math.round(usd * 100) / 100).toFixed(2)}`;
}

interface Wall {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function wall(ms: number, zone: string): Wall {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(ms)) p[part.type] = part.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The founder-local calendar day of an instant, as YYYY-MM-DD. */
export function localDay(nowMs: number, zone: string): string {
  const w = wall(nowMs, zone);
  return `${w.y}-${pad(w.mo)}-${pad(w.d)}`;
}

/** The instant of the founder's next local midnight (when the cap resets). DST-safe. */
export function nextResetMs(nowMs: number, zone: string): number {
  const w = wall(nowMs, zone);
  const target = Date.UTC(w.y, w.mo - 1, w.d + 1, 0, 0, 0);
  // The wall time of `guess` must read 00:00 on the next day; correct by the zone offset twice
  // (the second pass settles a DST change that happens between now and midnight).
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const g = wall(guess, zone);
    const asUtc = Date.UTC(g.y, g.mo - 1, g.d, g.h, g.mi, g.s);
    guess += target - asUtc;
  }
  return guess;
}

/** "12:00 AM on Tuesday" in the founder's zone. */
export function formatReset(ms: number, zone: string): string {
  const time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(ms);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(ms);
  return `${time} on ${day}`;
}

// --- reading the budget ---------------------------------------------------------------------

const SPENT_SQL = `coalesce(sum(case status when 'reserved' then reserved_usd when 'settled' then settled_usd else 0 end), 0)`;

export async function getCapUsd(client: PgClient | Db, ws: string): Promise<number> {
  const r = await client.query<{ c: string }>("select cost_cap_usd as c from workspaces where id = $1", [ws]);
  return r.rows.length ? Number(r.rows[0].c) : DEFAULT_CAP_USD;
}

export async function spentOnDay(client: PgClient | Db, ws: string, day: string): Promise<number> {
  const r = await client.query<{ s: string }>(`select ${SPENT_SQL} as s from cost_ledger where workspace_id = $1 and day = $2`, [ws, day]);
  return Number(r.rows[0].s);
}

async function spendPausedDay(client: PgClient | Db, ws: string): Promise<string | null> {
  const r = await client.query<{ d: string | null }>("select spend_paused_day::text as d from workspaces where id = $1", [ws]);
  return r.rows[0]?.d ?? null;
}

export interface BudgetStatus {
  day: string;
  capUsd: number;
  spentUsd: number;
  /** spent / cap (may exceed 1 when exempt kinds kept running). */
  fraction: number;
  discoveryPaused: boolean;
  researchPaused: boolean;
  spendPaused: boolean;
  resetsAtMs: number;
  /** A plain sentence for the meter, or null when nothing is paused. */
  message: string | null;
}

export function capReachedMessage(capUsd: number, resetsAtMs: number, zone: string): string {
  return `You reached today's daily limit of ${formatUsd(capUsd)}. Research and drafting are paused until it resets at ${formatReset(resetsAtMs, zone)}. Replies, opt-outs and meeting kits keep running.`;
}

export function discoveryPausedMessage(spentUsd: number, capUsd: number, resetsAtMs: number, zone: string): string {
  return `Finding new accounts is paused: you have used 80% of today's daily limit (${formatUsd(spentUsd)} of ${formatUsd(capUsd)}). It resets at ${formatReset(resetsAtMs, zone)}.`;
}

export async function budgetStatus(db: Db | PgClient, ws: string, opts: { nowMs: number; zone: string }): Promise<BudgetStatus> {
  const day = localDay(opts.nowMs, opts.zone);
  const capUsd = await getCapUsd(db, ws);
  const spentUsd = await spentOnDay(db, ws, day);
  const resetsAtMs = nextResetMs(opts.nowMs, opts.zone);
  const fraction = spentUsd / capUsd;
  const spendPaused = (await spendPausedDay(db, ws)) === day;
  const researchPaused = spentUsd >= capUsd;
  const discoveryPaused = spentUsd >= roundMicros(capUsd * DISCOVERY_STOP_FRACTION);
  let message: string | null = null;
  if (spendPaused) message = SPEND_LIMIT_MESSAGE;
  else if (researchPaused) message = capReachedMessage(capUsd, resetsAtMs, opts.zone);
  else if (discoveryPaused) message = discoveryPausedMessage(spentUsd, capUsd, resetsAtMs, opts.zone);
  return { day, capUsd, spentUsd, fraction, discoveryPaused, researchPaused, spendPaused, resetsAtMs, message };
}

// --- reserving ------------------------------------------------------------------------------

export type RefusalCode = "cost_cap" | "discovery_paused" | "spend_paused";

export type ReserveResult =
  | { ok: true; ledgerId: string }
  | { ok: false; code: RefusalCode; message: string; resetsAtMs: number };

export interface ReserveArgs {
  ws: string;
  kind: JobKind;
  usd: number;
  nowMs: number;
  zone: string;
  runId?: string | null;
  bulkRunId?: string | null;
}

export interface ReserveManyArgs extends Omit<ReserveArgs, "usd"> {
  amounts: number[];
}

export type ReserveManyResult =
  | { ok: true; ledgerIds: string[] }
  | { ok: false; code: RefusalCode; message: string; resetsAtMs: number };

async function refusal(tx: PgClient, args: Omit<ReserveArgs, "usd">, day: string): Promise<{ code: RefusalCode; message: string; resetsAtMs: number }> {
  const resetsAtMs = nextResetMs(args.nowMs, args.zone);
  const capUsd = await getCapUsd(tx, args.ws);
  if ((await spendPausedDay(tx, args.ws)) === day && capFraction(args.kind) !== null) {
    return { code: "spend_paused", message: SPEND_LIMIT_MESSAGE, resetsAtMs };
  }
  if (args.kind === "discovery") {
    const spent = await spentOnDay(tx, args.ws, day);
    return { code: "discovery_paused", message: discoveryPausedMessage(spent, capUsd, resetsAtMs, args.zone), resetsAtMs };
  }
  return { code: "cost_cap", message: capReachedMessage(capUsd, resetsAtMs, args.zone), resetsAtMs };
}

/**
 * Reserve every amount atomically inside an open transaction: all rows are inserted, or none.
 * Used by single calls (one amount) and by batches/bulk runs (their whole estimate, AI-22).
 */
export async function reserveManyTx(tx: PgClient, args: ReserveManyArgs): Promise<ReserveManyResult> {
  const day = localDay(args.nowMs, args.zone);
  const amounts = args.amounts.map(ceilMicros);
  if (amounts.some((a) => !Number.isFinite(a) || a < 0)) throw new Error("a reservation must be a finite amount >= 0");
  const total = roundMicros(amounts.reduce((s, a) => s + a, 0));
  const frac = capFraction(args.kind);

  // One statement checks the budget and inserts, so nothing can slip in between (AI-21).
  const r = await tx.query<{ id: string }>(
    `with budget as (
       select w.cost_cap_usd as cap,
              (w.spend_paused_day is not distinct from $2::date) as paused,
              (select ${SPENT_SQL} from cost_ledger l where l.workspace_id = w.id and l.day = $2::date) as spent
         from workspaces w where w.id = $1
     ), ok as (
       select 1 from budget
        where $5::numeric is null
           or (not paused and spent + $4::numeric <= cap * $5::numeric)
     )
     insert into cost_ledger (workspace_id, day, job_kind, run_id, bulk_run_id, status, reserved_usd, price_version)
     select $1, $2::date, $3, $7, $8, 'reserved', a, $6
       from unnest($9::numeric[]) as a, ok
     returning id`,
    [args.ws, day, args.kind, total, frac, PRICE_TABLE_VERSION, args.runId ?? null, args.bulkRunId ?? null, amounts],
  );
  if (r.rows.length === amounts.length && amounts.length > 0) return { ok: true, ledgerIds: r.rows.map((x) => x.id) };
  if (amounts.length === 0) return { ok: true, ledgerIds: [] };
  return { ok: false, ...(await refusal(tx, args, day)) };
}

export async function reserveTx(tx: PgClient, args: ReserveArgs): Promise<ReserveResult> {
  const r = await reserveManyTx(tx, { ...args, amounts: [args.usd] });
  return r.ok ? { ok: true, ledgerId: r.ledgerIds[0] } : r;
}

/** Reserve the worst-case cost of one call before it is made (AI-21). */
export async function reserve(db: Db, args: ReserveArgs): Promise<ReserveResult> {
  const out = await db.writeInfra(`cost-reserve:${crypto.randomUUID()}`, (tx) => reserveTx(tx, args));
  if (!out.result) throw new Error("reservation was not applied");
  return out.result;
}

/** Settle a reservation to the real cost of the call (from its usage fields). */
export async function settle(db: Db, ledgerId: string, actualUsd: number, opts: { runId?: string | null } = {}): Promise<void> {
  const usd = roundMicros(Math.max(0, actualUsd));
  await db.writeInfra(`cost-settle:${ledgerId}`, async (tx) => {
    await tx.query(
      "update cost_ledger set status = 'settled', settled_usd = $2, run_id = coalesce($3, run_id) where id = $1 and status = 'reserved'",
      [ledgerId, usd, opts.runId ?? null],
    );
  });
}

export async function settleTx(tx: PgClient, ledgerId: string, actualUsd: number): Promise<void> {
  await tx.query("update cost_ledger set status = 'settled', settled_usd = $2 where id = $1 and status = 'reserved'", [
    ledgerId,
    roundMicros(Math.max(0, actualUsd)),
  ]);
}

/** Release a reservation that was never billed (refused, errored, expired, canceled). */
export async function release(db: Db, ledgerId: string): Promise<void> {
  await db.writeInfra(`cost-release:${ledgerId}`, (tx) => releaseTx(tx, ledgerId));
}

export async function releaseTx(tx: PgClient, ledgerId: string): Promise<void> {
  await tx.query("update cost_ledger set status = 'released', settled_usd = 0 where id = $1 and status = 'reserved'", [ledgerId]);
}

// --- Anthropic's own spend limit (AI-15/AI-16) ------------------------------------------------

const STOPPABLE = JOB_KINDS.filter((k) => capFraction(k) !== null);

/** Pause the stoppable kinds for the rest of the founder's day and hold their queued jobs. */
export async function markSpendPaused(db: Db, ws: string, opts: { nowMs: number; zone: string }): Promise<void> {
  const day = localDay(opts.nowMs, opts.zone);
  await db.writeInfra(`spend-paused:${ws}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update workspaces set spend_paused_day = $2::date where id = $1", [ws, day]);
    await tx.query(
      "update jobs set status = 'paused', last_error = $3 where workspace_id = $1 and status in ('queued','retrying') and kind = any($2::text[])",
      [ws, STOPPABLE, SPEND_LIMIT_MESSAGE],
    );
  });
}

/** A successful call proves Anthropic accepts calls again: lift the pause. */
export async function clearSpendPaused(db: Db, ws: string): Promise<void> {
  if ((await spendPausedDay(db, ws)) === null) return;
  await db.writeInfra(`spend-clear:${ws}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update workspaces set spend_paused_day = null where id = $1 and spend_paused_day is not null", [ws]);
  });
}

// --- gating due jobs (80% rule) -------------------------------------------------------------

export interface GateVerdict {
  run: boolean;
  reason: string | null;
}

/**
 * Before a due job runs: a discovery job at 80% of the cap, or a research/drafting job at the
 * cap (or during an Anthropic spend-limit pause), is paused with a plain reason instead.
 */
export async function gateDueJob(db: Db, job: Job, opts: { nowMs: number; zone: string }): Promise<GateVerdict> {
  if (!isJobKind(job.kind)) return { run: true, reason: null };
  const frac = capFraction(job.kind);
  if (frac === null) return { run: true, reason: null };
  const st = await budgetStatus(db, job.workspaceId, opts);
  let reason: string | null = null;
  if (st.spendPaused) reason = st.message;
  else if (job.kind === "discovery" && st.discoveryPaused) reason = discoveryPausedMessage(st.spentUsd, st.capUsd, st.resetsAtMs, opts.zone);
  else if (st.researchPaused) reason = capReachedMessage(st.capUsd, st.resetsAtMs, opts.zone);
  if (!reason) return { run: true, reason: null };
  await db.writeInfra(`job-budget-pause:${job.id}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update jobs set status = 'paused', last_error = $2 where id = $1", [job.id, reason]);
  });
  return { run: false, reason };
}
