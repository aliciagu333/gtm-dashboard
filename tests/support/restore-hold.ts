// Unlocked test support (D133) for BP-13b: one place that reads and sets BP-13's
// `settings_local.restore_hold` (the "sending waits until the post-restore Gmail search and the
// Drive suppression merge have finished" flag, DB-101). The agreed seam is a column on
// settings_local (BP-13 migration, D470); settings_local is a name/value table, so if BP-13
// stores it as the row name = 'restore_hold' instead, only this file changes, never an assertion.
// Imports src by RELATIVE path so the node --test database rung (tsx) can load it.
import type { Db } from "../../src/lib/db/open";

async function hasColumn(db: Db): Promise<boolean> {
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from information_schema.columns where table_name = 'settings_local' and column_name = 'restore_hold'",
  );
  return Number(r.rows[0].n) > 0;
}

const truthy = (v: unknown): boolean => {
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === "string") return v !== "" && v !== "false";
  if (typeof v === "object" && v !== null && "on" in (v as Record<string, unknown>)) return truthy((v as { on: unknown }).on);
  return true; // true, a timestamp (held since …) or a non-empty json value
};

/** True while BP-13's restore hold is on (any row of the column set, or the named row set). */
export async function readRestoreHold(db: Db): Promise<boolean> {
  if (await hasColumn(db)) {
    const r = await db.query<{ h: unknown }>("select restore_hold as h from settings_local");
    return r.rows.some((x) => truthy(x.h));
  }
  const r = await db.query<{ v: unknown }>("select value as v from settings_local where name = 'restore_hold'");
  if (r.rows.length === 0) {
    // Neither the column nor the row exists: BP-13's migration has not run yet.
    throw new Error("settings_local.restore_hold does not exist yet (BP-13 migration, D470)");
  }
  return truthy(r.rows[0].v);
}
