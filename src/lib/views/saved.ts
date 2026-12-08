/**
 * Saved views (VIEW.save, Tier 2, F-S8-08, D620): a named set of filters and a sort for the
 * research list or the drafts list. Filter keys come from a fixed list, so a saved view can never
 * carry free text into a query; a key that is later retired is dropped on open with a notice.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const VIEW_LIMIT = 50;
export const VIEW_KINDS = ["research", "sequences"] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

/** Filter keys each list understands today. */
export const VIEW_FILTERS: Record<ViewKind, readonly string[]> = {
  research: ["owner", "tier", "strength", "last", "status", "segment", "stage", "fit_min", "signal", "search"],
  sequences: ["tier", "status", "segment", "channel", "search"],
};
export const VIEW_SORTS = ["rank", "company", "fit", "reason", "signal", "strength", "last_contacted", "owner", "stage_track", "name", "tier", "updated"] as const;

export type Filters = Record<string, unknown>;
/** Checked at save: `by` is one of VIEW_SORTS and `dir` is asc or desc. */
export interface Sort {
  by: string;
  dir: string;
}

export const VIEW_GONE_NOTICE = "That saved view was deleted.";

class ViewRefused extends Error {}

export const RETIRED_FILTER_NOTICE = "This filter is no longer available, so it was left out.";

function check(input: { name: unknown; kind: unknown; filters: unknown; sort: unknown }): true | string {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 1 || name.length > 60) return "Give the view a name of 1 to 60 characters.";
  if (!(VIEW_KINDS as readonly unknown[]).includes(input.kind)) return "A view is for the research list or the drafts list.";
  const kind = input.kind as ViewKind;
  if (!input.filters || typeof input.filters !== "object" || Array.isArray(input.filters)) return "Those filters aren't valid.";
  for (const k of Object.keys(input.filters)) if (!VIEW_FILTERS[kind].includes(k)) return "That filter isn't available.";
  const s = input.sort as Partial<Sort> | null;
  if (!s || typeof s !== "object" || !(VIEW_SORTS as readonly unknown[]).includes(s.by) || (s.dir !== "asc" && s.dir !== "desc")) return "That sort isn't available.";
  return true;
}

export async function saveView(
  db: Db,
  ctx: ActionContext,
  input: { name: string; kind: ViewKind; filters: Filters; sort: Sort },
): Promise<ActionResult<{ id: string }>> {
  const verdict = check(input);
  if (verdict !== true) return { ok: false, code: "invalid", message: verdict };
  const name = input.name.trim();
  let r: ActionResult<{ id: string }>;
  try {
    r = await runAction(db, ctx, {
    name: "view.save",
    idempotencyId: `view.save:${ctx.ws}:${name}:${crypto.randomUUID()}`,
    input,
    run: async (tx) => {
      const n = await tx.query<{ n: number }>("select count(*)::int as n from saved_views where workspace_id = $1", [ctx.ws]);
      if (n.rows[0].n >= VIEW_LIMIT) throw new ViewRefused(`You can keep up to ${VIEW_LIMIT} saved views. Delete one first.`);
      const dup = await tx.query("select 1 from saved_views where workspace_id = $1 and name = $2", [ctx.ws, name]);
      if (dup.rows.length > 0) throw new ViewRefused("A view with that name already exists.");
      const row = await tx.query<{ id: string }>(
        "insert into saved_views (workspace_id, owner_user_id, name, kind, filters, sort) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb) returning id",
        [ctx.ws, ctx.actorId ?? null, name, input.kind, JSON.stringify(input.filters), JSON.stringify(input.sort)],
      );
      return { id: row.rows[0].id };
    },
  });
  } catch (e) {
    if (e instanceof ViewRefused) return { ok: false, code: "invalid", message: e.message };
    throw e;
  }
  return r;
}

export async function openView(
  db: Pick<Db, "query">,
  a: { ws: string; id: string },
): Promise<{ found: boolean; name: string; kind: ViewKind; filters: Filters; sort: Sort; dropped: string[]; notice: string | null }> {
  const r = await db.query<{ name: string; kind: ViewKind; filters: Filters; sort: Sort }>(
    "select name, kind, filters, sort from saved_views where workspace_id = $1 and id = $2",
    [a.ws, a.id],
  );
  const v = r.rows[0];
  if (!v) return { found: false, name: "", kind: "research", filters: {}, sort: { by: "rank", dir: "desc" }, dropped: [], notice: VIEW_GONE_NOTICE };
  const filters: Filters = {};
  const dropped: string[] = [];
  for (const [k, val] of Object.entries(v.filters)) (VIEW_FILTERS[v.kind].includes(k) ? (filters[k] = val) : dropped.push(k));
  return { found: true, name: v.name, kind: v.kind, filters, sort: v.sort, dropped, notice: dropped.length ? RETIRED_FILTER_NOTICE : null };
}

export async function listViews(db: Pick<Db, "query">, a: { ws: string; kind: ViewKind }): Promise<{ id: string; name: string }[]> {
  const r = await db.query<{ id: string; name: string }>("select id, name from saved_views where workspace_id = $1 and kind = $2 order by name", [a.ws, a.kind]);
  return r.rows;
}
