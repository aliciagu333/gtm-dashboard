/**
 * Today's tip (BP-24, F-S1-14, D573, D576): reads what needs the founder now, picks the tip for
 * the most urgent kind, and, for replies, names the person who actually replied (SCREENS_SPEC §8).
 * The on/off switch is a local preference (settings_local "tips_enabled"), changed only through
 * the action wrapper. A Needs-you kind whose table a later prompt builds counts 0 until then.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { pickTip, topNeedsYouType, type NeedsYouCounts } from "./pick";
import type { NeedsYouType, Tip } from "./library";

const PREF = "tips_enabled";

async function tableExists(db: Db, name: string): Promise<boolean> {
  const r = await db.query<{ t: string | null }>("select to_regclass($1)::text as t", [`public.${name}`]);
  return r.rows[0].t !== null;
}

async function count(db: Db, table: string, sql: string, params: unknown[]): Promise<number> {
  if (!(await tableExists(db, table))) return 0;
  try {
    const r = await db.query<{ n: number }>(sql, params);
    return Number(r.rows[0].n);
  } catch {
    // A later prompt's table with other columns than expected: the tip falls back, nothing breaks.
    return 0;
  }
}

export async function tipsEnabled(db: Db): Promise<boolean> {
  const r = await db.query<{ value: unknown }>("select value from settings_local where name = $1", [PREF]);
  return r.rows.length === 0 || r.rows[0].value !== false;
}

/** How many items wait in each Needs-you cell. */
export async function needsYouCounts(db: Db, ws: string, nowMs: number): Promise<NeedsYouCounts> {
  const replies = await count(
    db,
    "replies",
    "select count(*)::int as n from replies where workspace_id = $1 and status in ('captured','needs_owner','waiting_owner') and not is_auto_reply",
    [ws],
  );
  const linkedin = await count(
    db,
    "sequence_steps",
    "select count(*)::int as n from sequence_steps where workspace_id = $1 and status = 'to_paste'",
    [ws],
  );
  const next24h = await count(
    db,
    "meetings",
    "select count(*)::int as n from meetings where workspace_id = $1 and starts_at between to_timestamp($2 / 1000.0) and to_timestamp($2 / 1000.0) + interval '24 hours'",
    [ws, nowMs],
  );
  const approve = await count(db, "sequences", "select count(*)::int as n from sequences where workspace_id = $1 and status = 'ready'", [ws]);
  return { replies, linkedin, next24h, approve };
}

export interface TodayTip {
  tip: Tip;
  needsYouType: NeedsYouType;
  /** For a replies tip: the person who replied. */
  personName?: string;
}

export async function todayTip(db: Db, ws: string, opts: { nowMs: number }): Promise<TodayTip | null> {
  if (!(await tipsEnabled(db))) return null;
  const type = topNeedsYouType(await needsYouCounts(db, ws, opts.nowMs));
  if (!type) return null;
  const tip = pickTip({ type, nowMs: opts.nowMs });
  if (!tip) return null;
  if (type !== "replies") return { tip, needsYouType: type };
  const who = await db.query<{ name: string }>(
    `select p.name from replies r join people p on p.id = r.person_id
      where r.workspace_id = $1 and r.status in ('captured','needs_owner','waiting_owner') and not r.is_auto_reply
      order by r.received_at desc limit 1`,
    [ws],
  );
  return { tip, needsYouType: type, personName: who.rows[0]?.name };
}

export function setTipsEnabled(db: Db, ctx: ActionContext, opts: { enabled: boolean; idempotencyId: string }): Promise<ActionResult<null>> {
  return runAction<null>(db, ctx, {
    name: "tips.set",
    idempotencyId: opts.idempotencyId,
    input: opts.enabled,
    validate: (v) => typeof v === "boolean" || "Choose on or off.",
    run: async (tx) => {
      await tx.query(
        "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
        [PREF, JSON.stringify(opts.enabled)],
      );
      return null;
    },
  });
}
