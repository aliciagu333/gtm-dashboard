// BP-18 test helpers: deals the BP-17 way (a held meeting confirmed as qualified), and a fast direct
// seed for volume (200+ deals) where only the board's read path is under test. A builder may widen
// these helpers (D145), never an assertion.
import type { Db } from "./db";
import { T0, scriptedAgents, writerOutput, reviewerVerdict } from "./drafting";
import { approverCtx } from "./approval";
import { seedMeeting, prefillOutput, HOUR, DAY } from "./meetings";
import { confirmOutcome } from "../../src/lib/meetings/outcome";

export { HOUR, DAY };

/** A qualified deal: meeting held at T0+1h, outcome confirmed qualified at T0+3h (BP-17, D520). */
export async function seedDeal(db: Db, o: { domain?: string; nextStepDate?: string; closeDate?: string } = {}) {
  const m = await seedMeeting(db, { startsAtMs: T0 + HOUR, domain: o.domain });
  const call = scriptedAgents({ qx: [{ text: "notes" }], outcome_prefill: [prefillOutput({ qualified: true })], writer: [writerOutput()], reviewer: [reviewerVerdict()] }).call;
  const r = await confirmOutcome(db, approverCtx(m.ws), {
    meetingId: m.meetingId,
    fields: { stageReached: "discovery", qualified: true, nextStep: "CFO call", nextStepDate: o.nextStepDate ?? "2026-12-12", closeReason: null, amountEst: 12000, closeDate: o.closeDate ?? "2027-02-28" },
    call,
    nowMs: T0 + 3 * HOUR,
  });
  if (!r.ok) throw new Error(r.message);
  const dealId = (await db.query<{ id: string }>("select id from deals where account_id = $1", [m.accountId])).rows[0].id;
  return { ...m, dealId };
}

/** Volume seed: accounts already in `opportunity` with one deal each (read-path tests only). */
export async function seedDealsDirect(db: Db, n: number) {
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  const stages = ["qualified", "evaluation", "proposal"];
  for (let i = 0; i < n; i++) {
    const acc = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, status) values ($1, $2, 'opportunity') returning id", [ws, `vol${i}.example.com`])).rows[0].id;
    await db.query("insert into deals (workspace_id, account_id, stage, amount_est, close_date) values ($1, $2, $3, 10000, date '2027-03-01')", [ws, acc, stages[i % 3]]);
  }
  return ws;
}
