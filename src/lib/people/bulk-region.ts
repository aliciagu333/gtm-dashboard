/**
 * REGION.bulk "Set region" on the selected Accounts rows (F-S4-17, D594). The region gate is one
 * function: every person goes through the single edit, setPersonRegion (compliance/region), so
 * the result equals the same number of single edits, each audited, each applying GC-A2. A
 * suppressed person is skipped and named. The region is always the Owner's choice: never guessed.
 */
import type { Db } from "../db/open";
import type { ActionContext, ActionResult } from "../db/action";
import { setPersonRegion, REGION_OPTIONS, REGION_SET_MESSAGES } from "../compliance/region";
import { createSuppressionChecker } from "../suppression/check";

export interface BulkRegionResult {
  updated: string[];
  skipped: Array<{ personId: string; name: string; reason: string }>;
}

export const BULK_REGION_SKIP_REASON = "Opted out (on your do-not-contact list), so left as it was.";
const CHOICES = new Set<string>(REGION_OPTIONS.map((o) => o.value));

export async function setRegionBulk(
  db: Db,
  ctx: ActionContext,
  input: { personIds: string[]; region: string; idempotencyId: string },
): Promise<ActionResult<BulkRegionResult>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: REGION_SET_MESSAGES.forbidden };
  // Bulk sets a real place only; "unknown" or anything made up is refused before anything changes.
  if (!CHOICES.has(String(input?.region))) return { ok: false, code: "invalid", message: REGION_SET_MESSAGES.region };
  const ids = [...new Set((input.personIds ?? []).map(String))];
  if (ids.length === 0) return { ok: false, code: "invalid", message: "Select at least one person." };
  const people = await db.query<{ id: string; name: string; email: string | null }>(
    "select id::text as id, name, email from people where workspace_id = $1 and id::text = any($2::text[])",
    [ctx.ws, ids],
  );
  const byId = new Map(people.rows.map((p) => [p.id, p]));
  const checker = createSuppressionChecker(db);
  const out: BulkRegionResult = { updated: [], skipped: [] };
  let anyApplied = false;
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) {
      out.skipped.push({ personId: id, name: "Unknown person", reason: REGION_SET_MESSAGES.person });
      continue;
    }
    if (p.email && (await checker.isSuppressed(ctx.ws, { email: p.email }))) {
      out.skipped.push({ personId: id, name: p.name, reason: BULK_REGION_SKIP_REASON });
      continue;
    }
    const r = await setPersonRegion(db, ctx, { personId: id, region: input.region, idempotencyId: `${input.idempotencyId}:${id}` });
    if (!r.ok) {
      out.skipped.push({ personId: id, name: p.name, reason: r.message });
      continue;
    }
    anyApplied ||= r.applied;
    out.updated.push(id);
  }
  return { ok: true, applied: anyApplied, data: out };
}
