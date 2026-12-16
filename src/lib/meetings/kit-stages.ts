/**
 * Kit-stage keys (BP-27, D601): the nine MEETING_KIT_SPEC stages a meeting kit is built for, and
 * the one table that maps each to the six board stages `deals.stage` keeps. The founder picks the
 * next meeting's kit stage on the meeting; the default is the stage after the kit stage of the
 * meeting with the latest confirmed outcome (handoff stays last).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

type Reader = Pick<PgClient, "query">;

export const KIT_STAGES = [
  "discovery",
  "demo",
  "technical_security",
  "pilot",
  "proposal",
  "negotiation",
  "procurement_legal",
  "close",
  "handoff",
] as const;
export type KitStage = (typeof KIT_STAGES)[number];

export type DealStage = "discovery" | "qualified" | "evaluation" | "proposal" | "won" | "lost";

/** The one mapping table (D601): a kit stage never moves the board backwards, never to lost. */
export const KIT_TO_DEAL_STAGE: Readonly<Record<KitStage, DealStage>> = {
  discovery: "discovery",
  demo: "qualified",
  technical_security: "evaluation",
  pilot: "evaluation",
  proposal: "proposal",
  negotiation: "proposal",
  procurement_legal: "proposal",
  close: "proposal",
  handoff: "won",
};

export const KIT_STAGE_LABELS: Readonly<Record<KitStage, string>> = {
  discovery: "Discovery",
  demo: "Demo",
  technical_security: "Technical and security review",
  pilot: "Pilot or design partner",
  proposal: "Proposal and pricing",
  negotiation: "Negotiation",
  procurement_legal: "Procurement and legal",
  close: "Close",
  handoff: "Handoff",
};

export const PICK_KIT_STAGE_MESSAGE = "Pick one of the meeting stages listed.";

export function isKitStage(v: unknown): v is KitStage {
  return typeof v === "string" && (KIT_STAGES as readonly string[]).includes(v);
}

export function nextKitStage(k: KitStage): KitStage {
  const i = KIT_STAGES.indexOf(k);
  return KIT_STAGES[Math.min(i + 1, KIT_STAGES.length - 1)];
}

/** The stage after the last confirmed outcome's kit stage; discovery with no confirmed outcome. */
export async function defaultKitStage(db: Reader, ws: string, accountId: string): Promise<KitStage> {
  const r = await db.query<{ stage: string | null }>(
    `select coalesce((select k.stage from meeting_kits k where k.meeting_id = m.id order by k.kit_version desc limit 1), m.kit_stage) as stage
       from meeting_outcomes o join meetings m on m.id = o.meeting_id
      where m.workspace_id = $1 and m.account_id = $2 and o.confirmed
      order by m.starts_at desc, o.updated_at desc limit 1`,
    [ws, accountId],
  );
  const last = r.rows[0]?.stage;
  return isKitStage(last) ? nextKitStage(last) : "discovery";
}

/** The kit stage for this meeting: the founder's pick, else its kit's, else the default. */
export async function meetingKitStage(db: Reader, ws: string, meetingId: string): Promise<KitStage> {
  const r = await db.query<{ kit_stage: string | null; account_id: string | null; built: string | null }>(
    `select m.kit_stage, m.account_id,
            (select k.stage from meeting_kits k where k.meeting_id = m.id order by k.kit_version desc limit 1) as built
       from meetings m where m.id = $1 and m.workspace_id = $2`,
    [meetingId, ws],
  );
  const m = r.rows[0];
  if (!m) return "discovery";
  if (isKitStage(m.kit_stage)) return m.kit_stage;
  if (isKitStage(m.built)) return m.built;
  return m.account_id ? defaultKitStage(db, ws, m.account_id) : "discovery";
}

/** KIT.stage: the founder picks the next meeting's kit stage (any stage; a deal may skip stages). */
export async function pickKitStage(
  db: Db,
  ctx: ActionContext,
  input: { meetingId: string; kitStage: KitStage; idempotencyId: string },
): Promise<ActionResult<{ kitStage: KitStage }>> {
  return runAction(db, ctx, {
    name: "meeting.kit_stage.pick",
    idempotencyId: input.idempotencyId,
    input: input.kitStage,
    subject: input.meetingId,
    validate: (k) => (isKitStage(k) ? true : PICK_KIT_STAGE_MESSAGE),
    run: async (tx) => {
      const r = await tx.query("update meetings set kit_stage = $3 where id = $1 and workspace_id = $2 returning id", [input.meetingId, ctx.ws, input.kitStage]);
      if (r.rows.length === 0) throw new Error("That meeting isn't in this workspace.");
      return { kitStage: input.kitStage };
    },
  });
}
