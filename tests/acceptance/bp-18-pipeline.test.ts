// BP-18 acceptance (Tier 2, written with the code): the pipeline board, slip flags with named
// reasons and sales-cycle thresholds, close with a reason (D169), Today's deals card.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, approverCtx, seedDeal, setCycle, HOUR, DAY } from "../support/pipeline";
import { count } from "../support/booking-seed";
import { loadBoard, moveDeal, closeDeal, setCloseDate, dealsNeedingAttention, BOARD_MESSAGES } from "@/lib/pipeline/board";
import { markBooked } from "@/lib/booking/actions";
import { setProviderForTest } from "@/lib/contracts/providers";
import type { LearningEvent } from "@/lib/contracts/events";

let db: Db | null = null;
afterEach(async () => {
  setProviderForTest("events-append", undefined);
  await db?.close();
  db = null;
});
const acct = async (d: Db, id: string) => (await d.query<{ status: string }>("select status from accounts where id = $1", [id])).rows[0].status;
const stageOf = async (d: Db, id: string) => (await d.query<{ stage: string }>("select stage from deals where id = $1", [id])).rows[0].stage;

describe("moves (F-S6-07)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Any deal moves by the \"Move to stage\" menu or by keyboard; dragging is never required (F-S6-07)."
  it("a move is one action with an audit row; Undo moves it back; a closed deal cannot move", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db);
    const r = await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, stage: "evaluation", nowMs: T0 + DAY });
    expect(r.ok && r.data).toEqual({ from: "qualified", to: "evaluation" });
    expect(await stageOf(db, d.dealId)).toBe("evaluation");
    await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, stage: "qualified", nowMs: T0 + DAY + 1 });
    expect(await stageOf(db, d.dealId)).toBe("qualified");
    expect(await count(db, "select * from audit_log where action = 'pipeline.move'")).toBe(2);
    expect((await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, stage: "won", nowMs: T0 + DAY + 2 })).ok).toBe(false);
  });
});

describe("slip flags (F-S6-08, F-S1-13)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "A deal with no dated next step for longer than its threshold is flagged \"No dated next step for {n} days\"; a scheduled meeting (including a rescheduled one) means no flag (F-S6-08)."
  it("no dated next step past the threshold is flagged with its reason; a scheduled meeting clears it", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db);
    await setCycle(db, d.ws, "lt_1m");
    const fresh = await loadBoard(db, d.ws, { nowMs: T0 + 2 * DAY });
    expect(fresh.deals[0].flags).toEqual([]);
    const late = await loadBoard(db, d.ws, { nowMs: T0 + 6 * DAY });
    expect(late.deals[0].flags.map((f) => f.text)).toContain("No dated next step for 5 days");
    const b = await markBooked(db, approverCtx(d.ws), { accountId: d.accountId, local: "2026-12-20T10:00", zone: "UTC", nowMs: T0 + 6 * DAY });
    expect(b.ok).toBe(true);
    expect((await loadBoard(db, d.ws, { nowMs: T0 + 6 * DAY + HOUR })).deals[0].flags).toEqual([]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "Different sales-cycle answers give different thresholds (7 days for the shortest cycle; from BP-04b `stage_rules`) (F-S1-13)."
  it("the shortest cycle flags a missing meeting after 7 days; the longest waits 21", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db, { nextStepDate: "2027-06-01" });
    await setCycle(db, d.ws, "lt_1m");
    const at = T0 + HOUR + 9 * DAY;
    expect((await loadBoard(db, d.ws, { nowMs: at })).deals[0].flags.map((f) => f.reason)).toEqual(["no_meeting"]);
    await setCycle(db, d.ws, "6m_plus");
    expect((await loadBoard(db, d.ws, { nowMs: at })).deals[0].flags).toEqual([]);
    expect((await loadBoard(db, d.ws, { nowMs: T0 + HOUR + 23 * DAY })).deals[0].flags.map((f) => f.text)).toEqual(["No meeting for 23 days"]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "A close date moved is flagged; each flag names its reason; Today's \"Deals that need attention\" shows stalled deals only, at most 3, each with one action."
  it("a moved close date is flagged; Today shows stalled deals only, at most 3, each with one link", async () => {
    db = await openMemoryDb();
    const deals = [];
    for (let i = 0; i < 5; i++) deals.push(await seedDeal(db, { domain: `d${i}.example.com`, nextStepDate: "2027-06-01" }));
    const ws = deals[0].ws;
    await setCycle(db, ws, "1_3m");
    await setCloseDate(db, approverCtx(ws), { dealId: deals[0].dealId, closeDate: "2027-03-15", nowMs: T0 + DAY });
    const b = await loadBoard(db, ws, { nowMs: T0 + 2 * DAY });
    expect(b.deals[0].dealId).toBe(deals[0].dealId);
    expect(b.deals[0].flags.map((f) => f.text)).toEqual(["Close date moved 1 time"]);
    expect(await dealsNeedingAttention(db, ws, T0 + 2 * DAY)).toEqual([
      { dealId: deals[0].dealId, company: "d0", stage: "Qualified", reason: "Close date moved 1 time", link: `/meetings?view=pipeline&id=${deals[0].dealId}` },
    ]);
    const later = await dealsNeedingAttention(db, ws, T0 + 30 * DAY);
    expect(later).toHaveLength(3);
    expect(b.counts).toEqual({ qualified: 5 });
  });
});

describe("close with a reason (D169)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Close as won or lost needs a reason; with a reason the deal and the account move together (`opportunity → won / lost`, D169); without a reason nothing moves. Lost reasons feed the seed disqualifier pattern."
  it("no reason: nothing moves; won and lost move the deal and the account together; lost feeds learning", async () => {
    db = await openMemoryDb();
    const got: LearningEvent[] = [];
    setProviderForTest("events-append", { append: async (_w, e) => (got.push(e), { id: "1" }), list: async () => [] });
    const w = await seedDeal(db, { domain: "won.example.com" });
    const none = await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: null, nowMs: T0 + DAY });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.message).toBe(BOARD_MESSAGES.needReason);
    expect(await stageOf(db, w.dealId)).toBe("qualified");
    expect(await acct(db, w.accountId)).toBe("opportunity");
    expect((await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: "clear_value", nowMs: T0 + DAY })).ok).toBe(true);
    expect([await stageOf(db, w.dealId), await acct(db, w.accountId)]).toEqual(["won", "won"]);

    const l = await seedDeal(db, { domain: "lost.example.com" });
    await closeDeal(db, approverCtx(l.ws), { dealId: l.dealId, outcome: "lost", reason: "no_budget", nowMs: T0 + DAY });
    expect([await stageOf(db, l.dealId), await acct(db, l.accountId)]).toEqual(["lost", "lost"]);
    expect((await db.query<{ lost_reason: string }>("select lost_reason from deals where id = $1", [l.dealId])).rows[0].lost_reason).toBe("no_budget");
    expect(got.filter((e) => e.type === "won" || e.type === "lost").map((e) => [e.type, e.data.close_reason])).toEqual([["won", "clear_value"], ["lost", "no_budget"]]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "with a reason the deal and the account move together (`opportunity → won / lost`, D169); without a reason nothing moves."
  it("the database refuses opportunity → won without a closed deal and a reason", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db);
    await expect(db.raw.query("update accounts set status = 'won', status_reason = 'x' where id = $1", [d.accountId])).rejects.toThrow(/closed deal with a reason/);
  });
});
