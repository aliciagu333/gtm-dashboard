/**
 * Bulk triage (BULK.triage, Tier 1, F-S8-08, D620). The action list is a fixed allow-list:
 * skip, later and research again. Any other name (approve, send, mark sent…) is refused before
 * anything is read or written. Each row goes through the same single-item handler as one card,
 * so the Account state machine refuses what it refuses; refused rows are left untouched and
 * listed with the reason. At most 500 rows, 100 per transaction with one audit row per batch,
 * and a re-run of the same batch is a no-op (idempotency key), so a stopped run resumes.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext } from "../db/action";
import { bulkEstimate, startBulkRun } from "../cost/actions";
import type { BulkEstimate } from "../cost/estimate";
import { isSkipReason, laterAccountTx, skipAccountTx, type SkipReason, type TriageOutcome } from "../accounts/triage";

export const BULK_ACTIONS = Object.freeze(["skip", "later", "research_again"] as const);
export type BulkAction = (typeof BULK_ACTIONS)[number];
export const BULK_KINDS = ["accounts", "sequences"] as const;
export type BulkKind = (typeof BULK_KINDS)[number];
export const BULK_MAX = 500;
export const BULK_BATCH = 100;

export const isBulkAction = (a: unknown): a is BulkAction => typeof a === "string" && (BULK_ACTIONS as readonly string[]).includes(a);

export type BulkCode = "not_allowed" | "too_many" | "invalid" | "needs_estimate" | "over_cap" | "forbidden";

export interface BulkResult {
  ok: boolean;
  code?: BulkCode;
  message?: string;
  applied: string[];
  refused: { id: string; reason: string }[];
  batches: number;
  estimate?: BulkEstimate & { accounts: number };
}

export interface BulkInput {
  action: BulkAction;
  kind: BulkKind;
  ids: string[];
  /** Checked: one of SKIP_REASONS for skip. */
  reason?: string;
  estimateSeen?: boolean;
  nowMs: number;
  zone?: string;
}

const fail = (code: BulkCode, message: string, extra: Partial<BulkResult> = {}): BulkResult => ({ ok: false, code, message, applied: [], refused: [], batches: 0, ...extra });

const DRAFTS_LATER = "Drafts can be triaged here once the review queue is available.";

export async function runBulk(db: Db, ctx: ActionContext, input: BulkInput): Promise<BulkResult> {
  // The allow-list is checked first, by exact name: nothing else is ever looked up.
  if (!isBulkAction(input?.action)) return fail("not_allowed", "Bulk actions are skip, later and research again. Approving and sending are always one at a time.");
  if (ctx.role !== "owner") return fail("forbidden", "Only the workspace owner can change accounts in this version.");
  if (!(BULK_KINDS as readonly string[]).includes(input.kind)) return fail("invalid", "Choose accounts or drafts.");
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((x) => typeof x === "string"))] : [];
  if (ids.length === 0) return fail("invalid", "Select at least one row.");
  if (ids.length > BULK_MAX) return fail("too_many", `Select up to ${BULK_MAX} rows at a time.`);
  if (input.action === "skip" && !isSkipReason(input.reason)) return fail("invalid", "Pick one reason for skipping: wrong fit, bad timing, already talking or other.");

  if (input.action === "research_again") {
    if (input.kind !== "accounts") return fail("invalid", "Research again is for accounts.");
    const est = await bulkEstimate(db, ctx.ws, ids.length);
    const estimate = { ...est, accounts: ids.length };
    if (input.estimateSeen !== true) return fail("needs_estimate", "Check the cost estimate first.", { estimate });
    const r = await startBulkRun(db, ctx, {
      accounts: ids,
      nowMs: input.nowMs,
      zone: input.zone ?? "UTC",
      kind: "research",
      idempotencyId: `bulk.research_again:${ctx.ws}:${input.nowMs}:${ids.length}:${ids[0]}`,
    });
    if (!r.ok) return fail(r.code === "cost_cap" ? "over_cap" : (r.code as BulkCode), r.message, { estimate });
    return { ok: true, applied: ids.slice(0, r.accepted), refused: [], batches: 1, estimate };
  }

  const applied: string[] = [];
  const refused: { id: string; reason: string }[] = [];
  let batches = 0;
  for (let i = 0; i < ids.length; i += BULK_BATCH) {
    const chunk = ids.slice(i, i + BULK_BATCH);
    const key = `bulk.${input.action}:${ctx.ws}:${input.nowMs}:${input.reason ?? ""}:${chunk[0]}:${chunk.length}`;
    const r = await runAction(db, ctx, {
      name: `bulk.${input.action}`,
      idempotencyId: key,
      input: chunk,
      subject: ctx.ws,
      run: async (tx) => {
        const out: { id: string; outcome: TriageOutcome }[] = [];
        for (const id of chunk) {
          let outcome: TriageOutcome;
          if (input.kind === "sequences") outcome = { ok: false, reason: DRAFTS_LATER };
          else if (input.action === "later") outcome = await laterAccountTx(tx, { ws: ctx.ws, id, nowMs: input.nowMs });
          else outcome = await skipAccountTx(tx, { ws: ctx.ws, id, reason: input.reason as SkipReason });
          out.push({ id, outcome });
        }
        return out;
      },
    });
    if (!r.ok) return { ...fail(r.code === "forbidden" ? "forbidden" : "invalid", r.message), applied, refused, batches };
    batches += 1;
    for (const x of r.data ?? []) (x.outcome.ok ? applied.push(x.id) : refused.push({ id: x.id, reason: x.outcome.reason }));
  }
  return { ok: true, applied, refused, batches };
}
