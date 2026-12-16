/**
 * Slip-threshold editing (BP-27, F-S6-08 Should, D603). The Owner edits the no-meeting window
 * (whole days, 1–90) and the close-date moves (1–5) that BP-18's slip flags use; every value is
 * our estimate (is_judgment). "Reset to defaults" puts back the sales cycle's values (BP-04b,
 * D168). Flags are computed from the stored deals when they are read, so a save recomputes them
 * at once and never changes a deal. Admin keeps its rule in the permissions map for BP-32.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { SLIP_DEFAULTS, SALES_CYCLES, type SalesCycle, type SlipKey } from "../stage/seed";

export type EditableSlipKey = "slip_no_meeting_days" | "slip_close_date_moves";

export const SLIP_LIMITS: Readonly<Record<EditableSlipKey, { min: number; max: number }>> = {
  slip_no_meeting_days: { min: 1, max: 90 },
  slip_close_date_moves: { min: 1, max: 5 },
};

export const SLIP_FIELD_LABELS: Readonly<Record<EditableSlipKey, string>> = {
  slip_no_meeting_days: "No meeting for (days)",
  slip_close_date_moves: "Close date moved (times)",
};

export const SLIP_MESSAGES = {
  slip_no_meeting_days: "No-meeting window: enter a whole number of days from 1 to 90.",
  slip_close_date_moves: "Close-date moves: enter a whole number from 1 to 5.",
  unknown: "Only the no-meeting window and close-date moves can be edited here.",
  none: "Change a value first.",
  noCycle: "Pick how long a sale usually takes in setup first.",
  saved: "Saved. Slip flags now use these values (our estimate).",
  reset: "Reset to your sales cycle's defaults.",
} as const;

/** The field message for one value, or null if it is valid. */
export function checkSlipValue(key: string, value: unknown): string | null {
  if (!(key in SLIP_LIMITS)) return SLIP_MESSAGES.unknown;
  const k = key as EditableSlipKey;
  const { min, max } = SLIP_LIMITS[k];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? null : SLIP_MESSAGES[k];
}

function checkValues(values: unknown): true | string {
  if (!values || typeof values !== "object") return SLIP_MESSAGES.none;
  const entries = Object.entries(values as Record<string, unknown>);
  if (entries.length === 0) return SLIP_MESSAGES.none;
  for (const [k, v] of entries) {
    const msg = checkSlipValue(k, v);
    if (msg) return msg;
  }
  return true;
}

async function writeRule(tx: { query: Db["query"] }, ws: string, key: SlipKey, value: number, nowMs: number): Promise<void> {
  await tx.query(
    `insert into stage_rules (workspace_id, stage, key, value, is_judgment, effective_from) values ($1, null, $2, $3, true, to_timestamp($4::double precision / 1000))
     on conflict (workspace_id, stage, key) do update set value = excluded.value, is_judgment = true, effective_from = excluded.effective_from, updated_at = now()`,
    [ws, key, value, nowMs],
  );
}

/** SLIP.edit */
export async function saveSlipThresholds(
  db: Db,
  ctx: ActionContext,
  input: { values: Partial<Record<EditableSlipKey, number>>; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ values: Partial<Record<EditableSlipKey, number>> }>> {
  return runAction(db, ctx, {
    name: "settings.slip.save",
    idempotencyId: input.idempotencyId,
    input: input.values,
    subject: ctx.ws,
    validate: checkValues,
    run: async (tx) => {
      for (const [k, v] of Object.entries(input.values)) await writeRule(tx, ctx.ws, k as SlipKey, v as number, input.nowMs);
      return { values: input.values };
    },
  });
}

/** SLIP.reset: the sales cycle's defaults (all three slip keys), our estimate. */
export async function resetSlipThresholds(db: Db, ctx: ActionContext, input: { idempotencyId: string; nowMs: number }): Promise<ActionResult<{ cycle: SalesCycle }>> {
  const r = await db.query<{ c: string | null }>("select sales_cycle as c from workspaces where id = $1", [ctx.ws]);
  const cycle = r.rows[0]?.c;
  return runAction(db, ctx, {
    name: "settings.slip.reset",
    idempotencyId: input.idempotencyId,
    input: cycle,
    subject: ctx.ws,
    validate: (c) => ((SALES_CYCLES as readonly unknown[]).includes(c) ? true : SLIP_MESSAGES.noCycle),
    run: async (tx) => {
      const c = cycle as SalesCycle;
      for (const [k, v] of Object.entries(SLIP_DEFAULTS[c])) await writeRule(tx, ctx.ws, k as SlipKey, v, input.nowMs);
      return { cycle: c };
    },
  });
}

/** The current values for the Settings → Pipeline section. */
export async function readSlipThresholds(db: Db, ws: string): Promise<Record<SlipKey, number | null>> {
  const r = await db.query<{ key: SlipKey; value: string }>(
    "select key, value::text as value from stage_rules where workspace_id = $1 and stage is null and key like 'slip\\_%'",
    [ws],
  );
  const out: Record<SlipKey, number | null> = { slip_no_next_step_days: null, slip_no_meeting_days: null, slip_close_date_moves: null };
  for (const row of r.rows) out[row.key] = Number(row.value);
  return out;
}
