/**
 * Owner away (BP-32 step 7, F-S8-15a, D653). Away dates, or 3 working days in the founder's time zone
 * with no signed Owner operation, pause sequences: nothing ages into a burst when the Owner returns.
 * Other devices judge "no reviews" from the age of the Owner's last signed operation.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { newId, rolesFor } from "./roles";

export const NO_REVIEW_WORKING_DAYS = 3;
const DAY_MS = 86_400_000;

export async function setAway(db: Db, ctx: ActionContext, o: { startMs: number; endMs: number }): Promise<ActionResult<{ id: string }>> {
  return runAction(db, ctx, {
    name: "owner.away.set",
    idempotencyId: `owner.away:${newId()}`,
    input: o,
    allowRoles: rolesFor("owner.away"),
    validate: () => (Number.isFinite(o.startMs) && Number.isFinite(o.endMs) && o.endMs > o.startMs ? true : "The end date must be after the start date."),
    subject: "owner_away",
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        "insert into owner_away (workspace_id, starts_at, ends_at) values ($1, to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0)) returning id",
        [ctx.ws, o.startMs, o.endMs],
      );
      return { id: r.rows[0].id };
    },
  });
}

function localDay(ms: number, tz: string): { key: string; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(ms);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { key: `${g("year")}-${g("month")}-${g("day")}`, weekday: g("weekday") };
}

/** Working days (Mon–Fri, founder's zone) whose local date falls after the last review's and up to now's. */
export function workingDaysSince(lastMs: number, nowMs: number, tz: string): number {
  if (nowMs <= lastMs) return 0;
  const start = localDay(lastMs, tz).key;
  const end = localDay(nowMs, tz).key;
  const seen = new Set<string>();
  let n = 0;
  for (let t = lastMs; t <= nowMs + DAY_MS; t += 6 * 3_600_000) {
    const d = localDay(Math.min(t, nowMs), tz);
    if (d.key <= start || d.key > end || seen.has(d.key)) continue;
    seen.add(d.key);
    if (d.weekday !== "Sat" && d.weekday !== "Sun") n++;
  }
  return n;
}

export async function ownerAwayState(
  db: Db,
  o: { ws: string; nowMs: number; lastOwnerOpMs: number; tz: string },
): Promise<{ paused: boolean; reason: "away" | "no_reviews" | null; oldestProposalAgeMs: number | null }> {
  const away = await db.query<{ n: number }>(
    "select count(*)::int as n from owner_away where workspace_id = $1 and starts_at <= to_timestamp($2 / 1000.0) and ends_at > to_timestamp($2 / 1000.0)",
    [o.ws, o.nowMs],
  );
  const oldest = await db.query<{ ms: number | string | null }>(
    "select (extract(epoch from min(created_at)) * 1000)::bigint as ms from owner_requests where workspace_id = $1 and status = 'waiting'",
    [o.ws],
  );
  const oldestProposalAgeMs = oldest.rows[0]?.ms == null ? null : o.nowMs - Number(oldest.rows[0].ms);
  if (Number(away.rows[0].n) > 0) return { paused: true, reason: "away", oldestProposalAgeMs };
  if (workingDaysSince(o.lastOwnerOpMs, o.nowMs, o.tz) >= NO_REVIEW_WORKING_DAYS) return { paused: true, reason: "no_reviews", oldestProposalAgeMs };
  return { paused: false, reason: null, oldestProposalAgeMs };
}
