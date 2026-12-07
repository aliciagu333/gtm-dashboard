// BP-05b: "Research more accounts" (RESEARCH.more; AGENTS §5 step 3; GC-G3 re-test). It replaces
// BP-03d's test-only bulk-run route. It never bypasses either gate: BP-05a's step-0 gate (also
// enforced by the database, step0_done) and BP-03d's estimate, first-run cap of 10 and daily
// limit (the whole estimate is reserved before anything is created; over the limit nothing is).
import { STEP0_FIRST } from "@/lib/research/batch";
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import type { BulkEstimate } from "../cost/estimate";
import { bulkEstimate, startBulkRun } from "../cost/actions";

export const MAX_REQUEST = 500;

export type EstimateResult = { ok: false; message: string } | { ok: true; estimate: BulkEstimate };
export type StartResult = { ok: true; accepted: number; message: string; runId: string | null } | { ok: false; message: string; code?: string };

async function step0Done(db: Db, ws: string): Promise<boolean> {
  const r = await db.query<{ done: boolean }>("select step0_done($1) as done", [ws]);
  return r.rows[0]?.done === true;
}

function validCount(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_REQUEST;
}

const COUNT_MESSAGE = `Enter a whole number of accounts from 1 to ${MAX_REQUEST}.`;

export async function estimateResearchMore(db: Db, ws: string, input: { accounts: number }): Promise<EstimateResult> {
  if (!(await step0Done(db, ws))) return { ok: false, message: STEP0_FIRST };
  if (!validCount(input.accounts)) return { ok: false, message: COUNT_MESSAGE };
  return { ok: true, estimate: await bulkEstimate(db, ws, input.accounts) };
}

export async function startResearchMore(
  db: Db,
  ctx: ActionContext,
  input: { accounts: number; nowMs: number; zone: string; idempotencyId: string },
): Promise<StartResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace owner can start research in this version." };
  if (!(await step0Done(db, ctx.ws))) return { ok: false, message: STEP0_FIRST };
  if (!validCount(input.accounts)) return { ok: false, code: "invalid", message: COUNT_MESSAGE };
  // One placeholder ref per account to find; the researcher (BP-05a) fills them in.
  const refs = Array.from({ length: input.accounts }, (_, i) => `more-${i + 1}`);
  const r = await startBulkRun(db, ctx, { accounts: refs, nowMs: input.nowMs, zone: input.zone, kind: "research", idempotencyId: `research-more:${input.idempotencyId}` });
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  const accepted = r.accepted;
  return {
    ok: true,
    accepted,
    runId: r.runId ?? null,
    message: `Started: researching ${accepted} ${accepted === 1 ? "account" : "accounts"}`,
  };
}
