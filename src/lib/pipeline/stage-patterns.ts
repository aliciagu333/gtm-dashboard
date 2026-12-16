/**
 * The stage-pattern tracker (BP-27, F-S6-17, D602). When at least 4 of the last 5 decided deals
 * with confirmed outcomes went through the same ordered kit stages, a flag is shown once for that
 * pattern and those deals: at seed "write the playbook" (the STAGE_PLAYBOOKS exit signal), at
 * Series A+ "consider a first sales hire", nothing at pre-seed. A dismissed flag never comes back
 * for the same deals. Evaluated when the app opens.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { KIT_STAGE_LABELS, isKitStage, type KitStage } from "../meetings/kit-stages";

type Reader = Pick<PgClient, "query">;
export const PATTERN_WINDOW = 5;
export const PATTERN_MIN = 4;
export type PatternAction = "write_playbook" | "dismiss";

export interface PatternFlag {
  id: string;
  pattern: KitStage[];
  dealIds: string[];
  status: "shown" | "acted" | "dismissed";
  text: string;
  actionLabel: string;
}

type CompanyStage = "pre_seed" | "seed" | "series_a_plus";

async function companyStage(db: Reader, ws: string): Promise<CompanyStage | null> {
  const r = await db.query<{ s: CompanyStage | null }>("select current_stage as s from workspaces where id = $1", [ws]);
  return r.rows[0]?.s ?? null;
}

export function patternText(stage: CompanyStage, pattern: readonly KitStage[], n: number): { text: string; actionLabel: string } {
  const path = pattern.map((k) => KIT_STAGE_LABELS[k]).join(" → ");
  const head = `${n} of the last ${PATTERN_WINDOW} deals went through the same stages: ${path}.`;
  return stage === "series_a_plus"
    ? { text: `${head} Your process repeats: consider a first sales hire.`, actionLabel: "Plan the first sales hire" }
    : { text: `${head} That is the sign to write the playbook down.`, actionLabel: "Write the playbook" };
}

/** The ordered kit stages of each of the last 5 decided deals with confirmed outcomes. */
async function recentPaths(db: Reader, ws: string): Promise<Array<{ dealId: string; path: KitStage[] }>> {
  const deals = await db.query<{ id: string; account_id: string }>(
    `select d.id, d.account_id from deals d
      where d.workspace_id = $1 and d.stage in ('won','lost')
        and exists (select 1 from meeting_outcomes o join meetings m on m.id = o.meeting_id where m.account_id = d.account_id and o.confirmed)
      order by coalesce(d.closed_at, d.updated_at) desc, d.id limit ${PATTERN_WINDOW}`,
    [ws],
  );
  const out: Array<{ dealId: string; path: KitStage[] }> = [];
  for (const d of deals.rows) {
    const s = await db.query<{ stage: string | null }>(
      `select coalesce((select k.stage from meeting_kits k where k.meeting_id = m.id order by k.kit_version desc limit 1), m.kit_stage) as stage
         from meetings m join meeting_outcomes o on o.meeting_id = m.id
        where m.workspace_id = $1 and m.account_id = $2 and o.confirmed order by m.starts_at, m.id`,
      [ws, d.account_id],
    );
    out.push({ dealId: d.id, path: s.rows.map((x) => x.stage).filter(isKitStage) });
  }
  return out;
}

/** Shows a flag when 4 of the last 5 share a path (idempotent: one row per pattern and deal set). */
export async function evaluateStagePatterns(db: Db, ws: string, nowMs: number): Promise<{ pattern: KitStage[]; dealIds: string[] } | null> {
  const stage = await companyStage(db, ws);
  if (stage !== "seed" && stage !== "series_a_plus") return null; // nothing at pre-seed (D602)
  const paths = await recentPaths(db, ws);
  const groups = new Map<string, { pattern: KitStage[]; dealIds: string[] }>();
  for (const p of paths) {
    if (p.path.length === 0) continue;
    const key = p.path.join(">");
    const g = groups.get(key) ?? { pattern: p.path, dealIds: [] };
    g.dealIds.push(p.dealId);
    groups.set(key, g);
  }
  const hit = [...groups.values()].find((g) => g.dealIds.length >= PATTERN_MIN);
  if (!hit) return null;
  const ids = [...hit.dealIds].sort();
  const key = `${hit.pattern.join(">")}|${ids.join(",")}`;
  await db.writeInfra(`stage-pattern:${ws}:${key}`, async (tx) => {
    await tx.query(
      `insert into stage_pattern_flags (workspace_id, pattern, deal_ids, pattern_key, status, created_at)
       values ($1, $2::jsonb, $3::uuid[], $4, 'shown', to_timestamp($5::double precision / 1000))
       on conflict (workspace_id, pattern_key) where pattern_key is not null do nothing`,
      [ws, JSON.stringify(hit.pattern), ids, key, nowMs],
    );
  });
  return { pattern: hit.pattern, dealIds: ids };
}

/** Flags still shown (not acted on or dismissed), with the text for the workspace's stage. */
export async function listPatternFlags(db: Reader, ws: string): Promise<PatternFlag[]> {
  const stage = await companyStage(db, ws);
  if (stage !== "seed" && stage !== "series_a_plus") return [];
  const r = await db.query<{ id: string; pattern: string[]; deal_ids: string[]; status: PatternFlag["status"] }>(
    "select id, pattern, deal_ids, status from stage_pattern_flags where workspace_id = $1 and status = 'shown' order by created_at desc",
    [ws],
  );
  return r.rows.map((x) => {
    const pattern = x.pattern.filter(isKitStage);
    return { id: x.id, pattern, dealIds: x.deal_ids, status: x.status, ...patternText(stage, pattern, x.deal_ids.length) };
  });
}

export const STAGE_PATTERN_MESSAGES = {
  action: "Pick Write the playbook or Dismiss.",
  acted: "Saved. Your playbook draft is below.",
  dismissed: "Dismissed. It won't show again for these deals.",
} as const;

/** PATTERN.ack: Write the playbook (acted, returns the next step) or Dismiss (closed). */
export async function actOnPatternFlag(
  db: Db,
  ctx: ActionContext,
  input: { flagId: string; action: PatternAction; idempotencyId: string },
): Promise<ActionResult<{ next: string | null }>> {
  return runAction(db, ctx, {
    name: "pipeline.pattern.ack",
    idempotencyId: input.idempotencyId,
    input: input.action,
    subject: input.flagId,
    validate: (a) => (a === "write_playbook" || a === "dismiss" ? true : STAGE_PATTERN_MESSAGES.action),
    run: async (tx) => {
      const status = input.action === "dismiss" ? "dismissed" : "acted";
      await tx.query("update stage_pattern_flags set status = $3, updated_at = now() where id = $1 and workspace_id = $2 and status = 'shown'", [
        input.flagId,
        ctx.ws,
        status,
      ]);
      return { next: input.action === "write_playbook" ? `/meetings?filter=pipeline&playbook=${input.flagId}` : null };
    },
  });
}

/** The playbook draft the "Write the playbook" step opens: the repeated stages with each one's goal. */
export async function playbookDraft(db: Reader, ws: string, flagId: string): Promise<{ stages: Array<{ key: KitStage; label: string }> } | null> {
  const r = await db.query<{ pattern: string[] }>("select pattern from stage_pattern_flags where id = $1 and workspace_id = $2", [flagId, ws]);
  const p = r.rows[0]?.pattern.filter(isKitStage);
  return p ? { stages: p.map((key) => ({ key, label: KIT_STAGE_LABELS[key] })) } : null;
}
