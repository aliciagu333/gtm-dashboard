// BP-18 acceptance: the pipeline board with menu/keyboard moves (F-S6-07, UI-76), slip flags with
// named reasons and cycle-based thresholds (F-S6-08, F-S1-13), close with a reason and the account
// guard (D169), and the proof library with one permission function (F-S6-15, CC-09).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { seedDeal, DAY, HOUR } from "../support/pipeline";
import { loadPipeline, moveDeal, undoMove, closeDeal, PIPELINE_STAGES } from "@/lib/pipeline/board";
import { slipFlags, defaultSlipThresholds, SALES_CYCLES, needsAttention } from "@/lib/pipeline/slip";
import { saveProof, setProofPermission, proofForDrafting } from "@/lib/proof/library";
import { approveSequence } from "@/lib/approval/approve";
import { markBooked } from "@/lib/booking/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const acct = async (d: Db, id: string) => (await d.query<{ status: string }>("select status from accounts where id = $1", [id])).rows[0].status;

describe("pipeline moves (F-S6-07, UI-76)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Given any deal When moved by the menu or by keyboard Then it moves; dragging is never required (F-S6-07, UI-76)."
  it("Move to stage changes the stage, writes a learning event and audit, and can be undone; won/lost only through close", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db);
    expect(PIPELINE_STAGES).toEqual(["discovery", "qualified", "evaluation", "proposal", "won", "lost"]);
    const r = await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, toStage: "evaluation", nowMs: T0 + DAY });
    expect(r.ok).toBe(true);
    expect((await db.query<{ stage: string }>("select stage from deals")).rows[0].stage).toBe("evaluation");
    expect(await count(db, "select * from events where type like 'deal_stage%'")).toBe(1);
    expect(await count(db, "select * from audit_log where action like 'deal.move%'")).toBe(1);
    expect((await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, toStage: "discovery", nowMs: T0 + DAY })).ok).toBe(true);
    expect((await undoMove(db, approverCtx(d.ws), { dealId: d.dealId, nowMs: T0 + DAY })).ok).toBe(true);
    expect((await db.query<{ stage: string }>("select stage from deals")).rows[0].stage).toBe("evaluation");
    for (const s of ["won", "lost"]) expect((await moveDeal(db, approverCtx(d.ws), { dealId: d.dealId, toStage: s as never, nowMs: T0 + DAY })).ok).toBe(false);
    expect((await moveDeal(db, approverCtx(d.ws, { role: "viewer" }), { dealId: d.dealId, toStage: "proposal", nowMs: T0 + DAY })).ok).toBe(false);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "| PIPE.filter.stage | Stage filter chips | Owner | Pipeline shown | Picks a stage | Only that stage's cards; count shown | None | No deals: empty state |"
  it("the stage filter shows only that stage with its count", async () => {
    db = await openMemoryDb();
    const a = await seedDeal(db, { domain: "a.example.com" });
    await seedDeal(db, { domain: "b.example.com" });
    await moveDeal(db, approverCtx(a.ws), { dealId: a.dealId, toStage: "proposal", nowMs: T0 + DAY });
    const p = await loadPipeline(db, a.ws, { nowMs: T0 + DAY, stage: "proposal" });
    expect(p.columns.map((c) => [c.stage, c.count])).toEqual([["proposal", 1]]);
    const empty = await loadPipeline(db, a.ws, { nowMs: T0 + DAY, stage: "won" });
    expect(empty.columns[0].count).toBe(0);
  });
});

describe("slip flags (F-S6-08, F-S1-13)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Given a deal with no dated next step for longer than its threshold Then it is flagged \"No dated next step for {n} days\"; Given a meeting scheduled Then no flag (F-S6-08)."
  it("no dated next step past the threshold is flagged by name; a scheduled (or rescheduled) meeting clears every flag", () => {
    const t = { noNextStepDays: 5, noMeetingDays: 10, closeDateMoves: 1 };
    const stale = { nextStepDate: null, lastActivityMs: T0 - 6 * DAY, lastMeetingMs: T0 - 6 * DAY, nextMeetingMs: null, closeDateChanges: 0 };
    expect(slipFlags({ deal: stale, thresholds: t, nowMs: T0 })).toEqual([{ reason: "no_next_step", text: "No dated next step for 6 days" }]);
    expect(slipFlags({ deal: { ...stale, nextMeetingMs: T0 + DAY }, thresholds: t, nowMs: T0 })).toEqual([]);
    expect(slipFlags({ deal: { ...stale, lastActivityMs: T0 - 4 * DAY, lastMeetingMs: T0 - 4 * DAY }, thresholds: t, nowMs: T0 })).toEqual([]);
    const quiet = slipFlags({ deal: { ...stale, nextStepDate: "2026-12-20", lastMeetingMs: T0 - 11 * DAY }, thresholds: t, nowMs: T0 });
    expect(quiet.map((f) => f.reason)).toEqual(["no_meeting"]);
    expect(quiet[0].text).toMatch(/^No meeting for 11 days$/);
    const moved = slipFlags({ deal: { ...stale, nextStepDate: "2026-12-20", lastMeetingMs: T0 - DAY, closeDateChanges: 1 }, thresholds: t, nowMs: T0 });
    expect(moved).toEqual([{ reason: "close_date_moved", text: "Close date moved 1 time" }]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "Given different sales-cycle answers Then thresholds differ accordingly (F-S6-08, F-S1-13)."
  it("defaults per sales cycle follow BP-04b's table and grow with the cycle", () => {
    expect(SALES_CYCLES).toHaveLength(4);
    expect(SALES_CYCLES.map((c) => defaultSlipThresholds(c))).toEqual([
      { noNextStepDays: 4, noMeetingDays: 7, closeDateMoves: 1 },
      { noNextStepDays: 5, noMeetingDays: 10, closeDateMoves: 1 },
      { noNextStepDays: 7, noMeetingDays: 14, closeDateMoves: 2 },
      { noNextStepDays: 10, noMeetingDays: 21, closeDateMoves: 2 },
    ]);
  });

  // @spec: docs/design/SCREENS_SPEC.md "Deals that need attention"
  it("Today's Deals that need attention: stalled only, at most 3, each with one action", async () => {
    db = await openMemoryDb();
    const deals = [];
    for (let i = 0; i < 5; i++) deals.push(await seedDeal(db, { domain: `st${i}.example.com`, nextStepDate: "2026-12-11" }));
    const fine = await seedDeal(db, { domain: "fine.example.com", nextStepDate: "2027-01-10" });
    await markBooked(db, approverCtx(fine.ws), { accountId: fine.accountId, personId: fine.personId, local: "2027-01-05T15:00", zone: "UTC", nowMs: T0 + 20 * DAY });
    const list = await needsAttention(db, fine.ws, { nowMs: T0 + 20 * DAY, thresholds: { noNextStepDays: 5, noMeetingDays: 10, closeDateMoves: 1 } });
    expect(list.length).toBeLessThanOrEqual(3);
    expect(list.length).toBeGreaterThan(0);
    for (const item of list) {
      expect(item.dealId).not.toBe(fine.dealId);
      expect(item.reasonText.length).toBeGreaterThan(0);
      expect(item.action.label.length).toBeGreaterThan(0);
    }
  });
});

describe("close with a reason (D169)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Given a deal closed as won or lost Then the account moves to won or lost with the reason; Given a close with no reason Then it is refused and nothing moves (D169)."
  it("won and lost move the account with the reason in one step; no reason is refused; a raw account move is refused", async () => {
    db = await openMemoryDb();
    const w = await seedDeal(db, { domain: "won.example.com" });
    const l = await seedDeal(db, { domain: "lost.example.com" });
    const none = await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: "  ", nowMs: T0 + DAY });
    expect(none.ok).toBe(false);
    expect(await acct(db, w.accountId)).toBe("opportunity");
    await expect(db.query("update accounts set status = 'won' where id = $1", [w.accountId])).rejects.toThrow();
    expect((await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: "Ramp time halved in the pilot", nowMs: T0 + DAY })).ok).toBe(true);
    expect(await acct(db, w.accountId)).toBe("won");
    expect((await closeDeal(db, approverCtx(l.ws), { dealId: l.dealId, outcome: "lost", reason: "no_budget", nowMs: T0 + DAY })).ok).toBe(true);
    expect(await acct(db, l.accountId)).toBe("lost");
    const d = (await db.query<{ stage: string; lost_reason: string | null }>("select stage, lost_reason from deals where id = $1", [l.dealId])).rows[0];
    expect(d).toEqual({ stage: "lost", lost_reason: "no_budget" });
    expect(await count(db, "select * from account_status_history where \"to\" in ('won','lost')")).toBe(2);
  });
});

describe("proof library (F-S6-15)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "Given a proof item marked anonymized When a draft uses it Then the customer is not named; Given no permission recorded Then no draft names the customer (F-S6-15)."
  it("anonymized proof never names the customer; no permission keeps it out of drafting; saving needs a permission", async () => {
    db = await openMemoryDb();
    const w = await seedDeal(db, { domain: "contoso.example.com" });
    await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: "Pilot worked", nowMs: T0 + DAY });
    const missing = await saveProof(db, approverCtx(w.ws), { dealId: w.dealId, customerName: "Contoso", metric: "Ramp time down 40%", quote: "New hires answered tickets in week one", permission: null as never });
    expect(missing.ok).toBe(false);
    const r = await saveProof(db, approverCtx(w.ws), { dealId: w.dealId, customerName: "Contoso", metric: "Ramp time down 40%", quote: "New hires answered tickets in week one", permission: "anonymized" });
    expect(r.ok).toBe(true);
    const items = await proofForDrafting(db, w.ws);
    expect(items).toHaveLength(1);
    expect(JSON.stringify(items)).not.toMatch(/Contoso/i);
    await setProofPermission(db, approverCtx(w.ws), { proofId: r.ok ? r.data!.proofId : "", permission: "none", nowMs: T0 + DAY });
    expect(await proofForDrafting(db, w.ws)).toEqual([]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "Given a permission lowered after drafts were written Then those drafts are voided and flagged for review (F-S6-15)."
  it("lowering named → anonymized voids the approval of a draft that named the customer and flags it", async () => {
    db = await openMemoryDb();
    const w = await seedDeal(db, { domain: "fabrikam.example.com" });
    await closeDeal(db, approverCtx(w.ws), { dealId: w.dealId, outcome: "won", reason: "Pilot worked", nowMs: T0 + DAY });
    const p = await saveProof(db, approverCtx(w.ws), { dealId: w.dealId, customerName: "Fabrikam", metric: "Ramp time down 40%", quote: "It just worked", permission: "named" });
    if (!p.ok) throw new Error(p.message);
    const s = await seedSequence(db, { domain: "prospect.example.com" });
    await db.query("update message_bodies set body = body || $2, proof_ids = array[$3]::uuid[] where step_id = $1", [s.stepIds[0], "\n\nFabrikam cut ramp time by 40%.", p.data!.proofId]);
    const ap = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 + DAY });
    expect(ap.ok).toBe(true);
    const r = await setProofPermission(db, approverCtx(w.ws), { proofId: p.data!.proofId, permission: "anonymized", nowMs: T0 + 2 * DAY });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.flaggedSteps).toContain(s.stepIds[0]);
    expect(await count(db, "select * from approvals where subject_id = $1 and undone_at is null", [s.sequenceId])).toBe(0);
    expect(await count(db, "select * from audit_log where action like 'proof.permission%'")).toBe(1);
  });
});
