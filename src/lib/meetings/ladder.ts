/**
 * The pre-seed commitment ladder (F-S6-14, FEATURES "5 rungs") and the commitment rate shown with
 * its denominator (F-S6-04). Rung names are the contracts enum (src/lib/contracts/enums.ts).
 */
import type { Db } from "../db/open";
import { LADDER_RUNG, type LadderRung } from "../contracts/enums";

export type Rung = Exclude<LadderRung, "none">;
export const LADDER_RUNGS: readonly Rung[] = LADDER_RUNG.filter((r): r is Rung => r !== "none");

export const RUNG_LABELS: Readonly<Record<LadderRung, string>> = {
  none: "None this time",
  user_call: "A user call",
  intro: "An intro",
  artifact: "An artifact or data",
  design_partner: "Design-partner agreement",
  paid_pilot: "Paid pilot",
};

export function isRung(v: unknown): v is LadderRung {
  return typeof v === "string" && (LADDER_RUNG as readonly string[]).includes(v);
}

export interface CommitmentRate {
  committed: number;
  asked: number;
  text: string;
}

/** Confirmed pre-seed outcomes: "asked" counts each one, "committed" those with a rung other than none. */
export async function commitmentRate(db: Db, ws: string): Promise<CommitmentRate> {
  const r = await db.query<{ asked: number; committed: number }>(
    `select count(*)::int as asked, count(*) filter (where o.ladder_rung <> 'none')::int as committed
       from meeting_outcomes o where o.workspace_id = $1 and o.confirmed and o.ladder_rung is not null`,
    [ws],
  );
  const asked = Number(r.rows[0]?.asked ?? 0);
  const committed = Number(r.rows[0]?.committed ?? 0);
  return { committed, asked, text: asked === 0 ? "No commitments asked yet" : `${committed} of ${asked} asked committed` };
}
