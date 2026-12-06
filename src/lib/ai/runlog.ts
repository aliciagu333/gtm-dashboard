/**
 * The local run log (F-X-07, bugs DB-92/AI-68). Every model run an agent makes is recorded
 * here: the model, the prompt version, the cost and a non-null request id, so a draft can link
 * back to exactly the run that produced it and a cost spike can be traced. Person data (emails,
 * names) is stored only hashed, and any free-text input/output is masked (DB-92, SEC-52).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { ModelResult, Outcome } from "./types";
import { hashPeople, maskValue } from "./mask";

export interface StartRunArgs {
  ws: string;
  jobType: string;
  model: string;
  promptVersion: string;
  configVersion?: string;
}

export interface StartRunResult {
  runId: string;
  traceId: string;
}

const STATUS: Record<Outcome, string> = {
  ok: "ok",
  refused: "refused",
  truncated: "truncated",
  empty: "empty",
  error: "error",
};

/** Open a run row with a provisional (non-null) request id; finishRun fills in the real one. */
export async function startRun(db: Db, args: StartRunArgs): Promise<StartRunResult> {
  const runId = crypto.randomUUID();
  const traceId = crypto.randomUUID();
  await db.writeInfra(`run.start:${runId}`, async (tx: PgClient) => {
    await tx.query(
      `insert into agent_runs
         (id, workspace_id, job_type, trace_id, model, prompt_version, config_version, status, request_id)
       values ($1,$2,$3,$4,$5,$6,$7,'running',$8)`,
      [runId, args.ws, args.jobType, traceId, args.model, args.promptVersion, args.configVersion ?? null, `pending:${traceId}`],
    );
  });
  return { runId, traceId };
}

export interface FinishRunArgs {
  result: ModelResult;
  personValues?: string[];
  input?: unknown;
  output?: unknown;
}

/** Deep-replace each known person value in a masked tree with its hash. */
function replacePeople(value: unknown, people: Array<{ value: string; hash: string }>): unknown {
  if (typeof value === "string") {
    let s = value;
    for (const p of people) s = s.split(p.value).join(`person:${p.hash}`);
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => replacePeople(v, people));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = replacePeople(v, people);
    return out;
  }
  return value;
}

export async function finishRun(db: Db, runId: string, args: FinishRunArgs): Promise<void> {
  const { result } = args;
  const hashes = args.personValues?.length ? await hashPeople(args.personValues) : [];
  const people = (args.personValues ?? []).map((value, i) => ({ value, hash: hashes[i] }));

  const maskInput = args.input === undefined ? null : replacePeople(await maskValue(args.input), people);
  const maskOutput = args.output === undefined ? null : replacePeople(await maskValue(args.output), people);

  const requestId = result.requestId ?? `none:${result.outcome}`;
  const stopDetails = result.stopDetails ? JSON.stringify(result.stopDetails) : null;

  await db.writeInfra(`run.finish:${runId}`, async (tx: PgClient) => {
    await tx.query(
      `update agent_runs set
         status = $2, outcome = $3, request_id = $4,
         usage = $5::jsonb, cost_usd = $6, stop_details = $7::jsonb, error = $8,
         person_ids = $9::jsonb, input_masked = $10, output_masked = $11, updated_at = now()
       where id = $1`,
      [
        runId,
        STATUS[result.outcome],
        result.outcome,
        requestId,
        JSON.stringify(result.usage ?? {}),
        result.costUsd ?? 0,
        stopDetails,
        result.message ?? null,
        JSON.stringify(hashes),
        maskInput === null ? null : JSON.stringify(maskInput),
        maskOutput === null ? null : JSON.stringify(maskOutput),
      ],
    );
  });
}

export interface RunRow {
  id: string;
  workspace_id: string;
  job_type: string;
  trace_id: string;
  model: string;
  prompt_version: string;
  config_version: string | null;
  status: string;
  outcome: string | null;
  request_id: string;
  usage: unknown;
  cost_usd: number;
  stop_details: unknown;
  error: string | null;
  person_ids: unknown;
  input_masked: string | null;
  output_masked: string | null;
}

export async function getRun(db: Db, runId: string): Promise<RunRow | null> {
  const r = await db.query<RunRow>("select * from agent_runs where id = $1", [runId]);
  return r.rows[0] ?? null;
}

export interface LinkOutputArgs {
  ws: string;
  runId: string;
  kind: string;
}

/** Record that an output (a draft, a fact, …) was produced by a run, so it links back to it. */
export async function linkOutput(db: Db, args: LinkOutputArgs): Promise<{ outputId: string }> {
  const outputId = crypto.randomUUID();
  await db.writeInfra(`run.output:${outputId}`, async (tx: PgClient) => {
    await tx.query(
      "insert into agent_outputs (id, workspace_id, run_id, kind) values ($1,$2,$3,$4)",
      [outputId, args.ws, args.runId, args.kind],
    );
  });
  return { outputId };
}

export interface RunForOutput {
  model: string;
  prompt_version: string;
  cost_usd: number;
}

export async function runForOutput(db: Db, outputId: string): Promise<RunForOutput | null> {
  const r = await db.query<RunForOutput>(
    `select r.model, r.prompt_version, r.cost_usd
       from agent_outputs o join agent_runs r on r.id = o.run_id
      where o.id = $1`,
    [outputId],
  );
  return r.rows[0] ?? null;
}
