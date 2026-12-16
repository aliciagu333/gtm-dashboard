// BP-18 test helpers (D530): a deal the BP-17 way (a held meeting, outcome confirmed as qualified),
// and the sales-cycle slip rules as BP-04b seeds them.
import type { Db } from "./db";
import { T0, approverCtx, seedMeeting, HOUR, DAY } from "./meetings";
import { confirmOutcome } from "../../src/lib/meetings/outcome";
import { SLIP_DEFAULTS, type SalesCycle } from "../../src/lib/stage/seed";

export { T0, approverCtx, HOUR, DAY };

export async function seedDeal(db: Db, o: { domain?: string; startsAtMs?: number; nextStepDate?: string } = {}) {
  const m = await seedMeeting(db, { domain: o.domain, startsAtMs: o.startsAtMs ?? T0 + HOUR });
  const r = await confirmOutcome(db, approverCtx(m.ws), {
    meetingId: m.meetingId,
    fields: { stageReached: "discovery", qualified: true, nextStep: "CFO call", nextStepDate: o.nextStepDate ?? "2026-12-09", closeReason: null, amountEst: 9000, closeDate: "2027-02-28" },
    nowMs: (o.startsAtMs ?? T0 + HOUR) + HOUR,
  });
  if (!r.ok || !r.data?.dealId) throw new Error(r.ok ? "no deal" : r.message);
  return { ...m, dealId: r.data.dealId };
}

export async function setCycle(db: Db, ws: string, cycle: SalesCycle): Promise<void> {
  for (const [key, value] of Object.entries(SLIP_DEFAULTS[cycle])) {
    await db.raw.query(
      `insert into stage_rules (workspace_id, stage, key, value) values ($1, null, $2, $3)
       on conflict (workspace_id, stage, key) do update set value = excluded.value`,
      [ws, key, value],
    );
  }
}
