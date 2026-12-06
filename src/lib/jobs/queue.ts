/**
 * The local job queue (AGENTS §3, bugs JOB-01/02/04/06/08/17/39, AI-66/67, CC-19). The leader
 * tab runs due jobs. Every job has a deterministic idempotency key (a hash of kind + workspace
 * + payload, never a random id — JOB-04) so enqueuing the same work twice dedupes. A job's
 * steps are each claimed in idempotency_keys before they run, so a retry re-runs no side effect
 * (AI-66/JOB-01). A crash is recorded in diagnostics, never swallowed (CC-19); a job stuck with
 * a stale heartbeat is reaped (JOB-08); an old tab refuses a newer job schema (JOB-17).
 */
import type { Db } from "../db/open";
import { recordDiagnostic } from "../db/diagnostics";
import { maskLogEntry } from "../ai/log";
import { nextWorkingWindow } from "./schedule";

export const CURRENT_JOB_SCHEMA_VERSION = 1;

// --- deterministic idempotency key (JOB-04/AI-67) -------------------------------------------

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const keys = Object.keys(v as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(",")}}`;
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** A stable, order-independent idempotency key for a job (never random — JOB-04). */
export function jobKey(kind: string, ws: string, payload: unknown): string {
  return fnv1a(`${kind}|${ws}|${stableStringify(payload)}`);
}

// --- payload versioning (JOB-06) ------------------------------------------------------------

export interface ParsedPayload {
  ok: boolean;
  version?: number;
  data?: unknown;
}

/** Parse a job payload by its schema version; an unknown or missing version fails safe. */
export function parsePayload(payload: unknown): ParsedPayload {
  const version =
    payload && typeof payload === "object" ? (payload as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (typeof version !== "number") return { ok: false };
  switch (version) {
    case CURRENT_JOB_SCHEMA_VERSION:
      return { ok: true, version, data: payload };
    default:
      return { ok: false, version };
  }
}

// --- job row mapping ------------------------------------------------------------------------

export interface Job {
  id: string;
  workspaceId: string;
  kind: string;
  payload: unknown;
  schemaVersion: number;
  idempotencyKey: string;
  runAfterMs: number;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  watermarkMs: number | null;
}

interface JobRow {
  id: string;
  workspace_id: string;
  kind: string;
  payload: unknown;
  schema_version: number;
  idempotency_key: string;
  run_after_ms: string | number;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  watermark_ms: string | number | null;
}

const JOB_SELECT = `
  select *, (extract(epoch from run_after)*1000)::bigint as run_after_ms,
         (extract(epoch from watermark)*1000)::bigint as watermark_ms
    from jobs`;

function toJob(r: JobRow): Job {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    kind: r.kind,
    payload: r.payload,
    schemaVersion: Number(r.schema_version),
    idempotencyKey: r.idempotency_key,
    runAfterMs: Number(r.run_after_ms),
    status: r.status,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    lastError: r.last_error,
    watermarkMs: r.watermark_ms === null ? null : Number(r.watermark_ms),
  };
}

export async function getJob(db: Db, jobId: string): Promise<Job> {
  const r = await db.query<JobRow>(`${JOB_SELECT} where id = $1`, [jobId]);
  if (r.rows.length === 0) throw new Error(`job ${jobId} not found`);
  return toJob(r.rows[0]);
}

/** Jobs that are due now and that this app version understands (schema_version <= current). */
export async function claimDueJobs(db: Db, nowMs: number): Promise<Job[]> {
  const r = await db.query<JobRow>(
    `${JOB_SELECT}
      where status in ('queued','retrying')
        and schema_version <= $2
        and run_after <= to_timestamp($1 / 1000.0)
      order by run_after`,
    [nowMs, CURRENT_JOB_SCHEMA_VERSION],
  );
  return r.rows.map(toJob);
}

/** Jobs stored by a newer app version — held, not run; the tab is told to reload (JOB-17). */
export async function pickNewerVersionJobs(db: Db): Promise<Job[]> {
  const r = await db.query<JobRow>(`${JOB_SELECT} where schema_version > $1`, [CURRENT_JOB_SCHEMA_VERSION]);
  return r.rows.map(toJob);
}

// --- enqueue (dedupes on the deterministic key) ---------------------------------------------

export interface EnqueueArgs {
  ws: string;
  kind: string;
  payload: unknown;
  runAfterMs: number;
  schemaVersion?: number;
  maxAttempts?: number;
}

export async function enqueue(db: Db, args: EnqueueArgs): Promise<{ enqueued: boolean; jobId: string }> {
  const key = jobKey(args.kind, args.ws, args.payload);
  const schemaVersion = args.schemaVersion ?? CURRENT_JOB_SCHEMA_VERSION;
  const maxAttempts = args.maxAttempts ?? 3;
  const newId = crypto.randomUUID();
  // Routed through writeInfra (BR-3): exactly-once, no founder change-counter bump. The jobs
  // unique(workspace_id, idempotency_key) also dedupes, so a double enqueue is a safe no-op.
  const res = await db.writeInfra(`enqueue:${args.ws}:${key}`, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into jobs (id, workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
         values ($1,$2,$3,$4::jsonb,$5,$6,to_timestamp($7 / 1000.0),'queued',0,$8)
       on conflict (workspace_id, idempotency_key) do nothing
       returning id`,
      [newId, args.ws, args.kind, JSON.stringify(args.payload), schemaVersion, key, args.runAfterMs, maxAttempts],
    );
    return r.rows[0]?.id ?? null;
  });
  if (res.applied && res.result) return { enqueued: true, jobId: res.result };
  const existing = await db.query<{ id: string }>(
    "select id from jobs where workspace_id = $1 and idempotency_key = $2",
    [args.ws, key],
  );
  return { enqueued: false, jobId: existing.rows[0].id };
}

// --- running, heartbeats, reaping -----------------------------------------------------------

/** Mark a job running and record a heartbeat (so a crash can later be reaped — JOB-08). */
export async function startRunning(db: Db, jobId: string, nowMs: number): Promise<void> {
  await db.writeInfra(`run-start:${jobId}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update jobs set status = 'running' where id = $1", [jobId]);
    await tx.query("insert into job_heartbeats (job_id, at) values ($1, to_timestamp($2 / 1000.0))", [jobId, nowMs]);
  });
}

/** Move any running job whose last heartbeat is older than stuckAfterMs to 'stuck' (JOB-08). */
export async function reapStuckJobs(db: Db, opts: { nowMs: number; stuckAfterMs: number }): Promise<number> {
  const threshold = opts.nowMs - opts.stuckAfterMs;
  const res = await db.writeInfra(`reap:${crypto.randomUUID()}`, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `update jobs set status = 'stuck'
        where status = 'running'
          and coalesce(
                (select max(extract(epoch from at) * 1000) from job_heartbeats where job_id = jobs.id),
                0
              ) < $1
       returning id`,
      [threshold],
    );
    return r.rows.length;
  });
  return res.result ?? 0;
}

// --- overdue re-evaluation and reschedule (JOB-44) ------------------------------------------

export async function reevaluateOverdue(
  db: Db,
  opts: { nowMs: number; zone: string },
): Promise<{ reevaluated: Job[] }> {
  const due = await db.query<{ id: string }>(
    "select id from jobs where status in ('queued','retrying') and run_after <= to_timestamp($1 / 1000.0)",
    [opts.nowMs],
  );
  const reevaluated: Job[] = [];
  for (const row of due.rows) {
    const next = nextWorkingWindow(opts.nowMs, opts.zone);
    await db.writeInfra(`reeval:${row.id}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query("update jobs set run_after = to_timestamp($2 / 1000.0), status = 'queued' where id = $1", [row.id, next]);
    });
    reevaluated.push(await getJob(db, row.id));
  }
  return { reevaluated };
}

// --- run one job ----------------------------------------------------------------------------

export interface StepResult<T> {
  applied: boolean;
  result: T | null;
}

export interface JobContext {
  job: Job;
  /** Run a named step exactly once across retries; a replay skips it (AI-66/JOB-01). */
  step: <T>(name: string, fn: () => Promise<T>) => Promise<StepResult<T>>;
}

export type JobHandler = (ctx: JobContext) => Promise<void>;

export interface RunJobResult {
  status: string;
  ran: boolean;
  attempts: number;
}

export async function runJob(db: Db, job: Job, handler: JobHandler, opts: { nowMs: number }): Promise<RunJobResult> {
  if (job.status === "done" || job.status === "skipped" || job.status === "stuck") {
    return { status: job.status, ran: false, attempts: job.attempts };
  }

  await startRunning(db, job.id, opts.nowMs);

  const ctx: JobContext = {
    job,
    step: async <T>(name: string, fn: () => Promise<T>): Promise<StepResult<T>> => {
      // The exactly-once step primitive (the same idempotency-key claim writeInfra makes). It is
      // a direct claim rather than a writeInfra tx because fn may itself open a writeInfra
      // transaction (e.g. linkOutput), and PGlite has no nested transactions. The claim commits
      // before fn runs, so a later crash still leaves the step claimed and a retry skips it.
      const claim = await db.query<{ id: string }>(
        "insert into idempotency_keys (id) values ($1) on conflict do nothing returning id",
        [`job:${job.id}:step:${name}`],
      );
      if (claim.rows.length === 0) return { applied: false, result: null };
      const result = await fn();
      return { applied: true, result };
    },
  };

  try {
    await handler(ctx);
    const attempts = job.attempts + 1;
    await db.writeInfra(`job-done:${job.id}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query(
        "update jobs set status = 'done', attempts = $2, watermark = to_timestamp($3 / 1000.0) where id = $1",
        [job.id, attempts, opts.nowMs],
      );
    });
    return { status: "done", ran: true, attempts };
  } catch (e) {
    const attempts = job.attempts + 1;
    const status = attempts < job.maxAttempts ? "retrying" : "stuck";
    const message = e instanceof Error ? e.message : String(e);
    await db.writeInfra(`job-fail:${job.id}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query("update jobs set status = $2, attempts = $3, last_error = $4 where id = $1", [
        job.id,
        status,
        attempts,
        message,
      ]);
    });
    // CC-19: a failure is always recorded, never swallowed (via the sanctioned diagnostics writer).
    const entry = maskLogEntry({ code: "job_failed", context: { jobId: job.id, kind: job.kind, error: message } });
    await recordDiagnostic(db.raw, { code: entry.code, context: entry.context });
    return { status, ran: true, attempts };
  }
}
