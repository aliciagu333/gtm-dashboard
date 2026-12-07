// BP-27 acceptance (tests-first, tests-ahead draft): slip-threshold editing by the Owner (F-S6-08
// Should, D603) on top of BP-04b's per-cycle defaults and BP-18's flags: whole days, 1–90 for the
// no-meeting window and 1–5 for close-date moves (our estimate, shown as such); "Reset to defaults";
// saving recomputes flags from the stored deals without changing them. PERMISSIONS keeps the
// Admin rule in the map for BP-32 (v1: Owner only).
//
// Module API these tests fix:
//   @/lib/pipeline/slip-settings  SLIP_LIMITS = { slip_no_meeting_days: { min: 1, max: 90 }, slip_close_date_moves: { min: 1, max: 5 } }
//                                 saveSlipThresholds(db, ctx, { values: Partial<Record<key, number>>, idempotencyId, nowMs })
//                                   -> ActionResult (invalid: code "invalid", message names the field and its range)
//                                 resetSlipThresholds(db, ctx, { idempotencyId, nowMs }) -> ActionResult
//   BP-04b @/lib/stage/config     readStageRules(db, ws) -> Record<key, { value, isJudgment }>
//   BP-18  (seam in tests/support/kit-extras.ts) computeSlipFlags
//   @/lib/ui/permissions          can(role, "edit_slip_thresholds")
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, idem, setUpWorkspace, seedOpenDeal, slipFlagsFor, count, tableDump, SLIP_DEFAULTS } from "../support/kit-extras";
import { SLIP_LIMITS, saveSlipThresholds, resetSlipThresholds } from "@/lib/pipeline/slip-settings";
import { readStageRules } from "@/lib/stage/config";
import { can } from "@/lib/ui/permissions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const NOW = T0;
const rulesOf = async (d: Db, ws: string) => {
  const r = await readStageRules(d, ws);
  return { meeting: r.slip_no_meeting_days, moves: r.slip_close_date_moves, nextStep: r.slip_no_next_step_days };
};

describe("slip-threshold editing (F-S6-08 Should)", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "whole days, 1–90 for the no-meeting window and 1–5 for close-date moves (our estimate, shown as such)"
  it("limits are the prompt's; a saved value is stored as our estimate", async () => {
    expect(SLIP_LIMITS).toMatchObject({ slip_no_meeting_days: { min: 1, max: 90 }, slip_close_date_moves: { min: 1, max: 5 } });
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { cycle: "3_6m" });
    expect((await rulesOf(db, ctx.ws)).meeting).toEqual({ value: 14, isJudgment: true });
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await saveSlipThresholds(db, ctx, { values: { slip_no_meeting_days: 30, slip_close_date_moves: 3 }, idempotencyId: idem("slip"), nowMs: NOW });
    expect(r.ok).toBe(true);
    const after = await rulesOf(db, ctx.ws);
    expect(after.meeting).toEqual({ value: 30, isJudgment: true });
    expect(after.moves).toEqual({ value: 3, isJudgment: true });
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
  });

  for (const bad of [
    { key: "slip_no_meeting_days", value: 0, range: /1[^0-9]+90/ },
    { key: "slip_no_meeting_days", value: 91, range: /1[^0-9]+90/ },
    { key: "slip_no_meeting_days", value: 2.5, range: /whole|1[^0-9]+90/i },
    { key: "slip_no_meeting_days", value: Number.NaN, range: /1[^0-9]+90/ },
    { key: "slip_close_date_moves", value: 6, range: /1[^0-9]+5/ },
    { key: "slip_close_date_moves", value: 0, range: /1[^0-9]+5/ },
  ] as const) {
    // @spec: prompts/BP-27-kit-pipeline-extras.md "Given an edited slip threshold Then the flags recompute from the stored deals and an invalid value is refused with a field message (F-S6-08)."
    it(`${bad.key} = ${bad.value} is refused with a field message; nothing changes`, async () => {
      db = await openMemoryDb();
      const ctx = await setUpWorkspace(db, { cycle: "3_6m" });
      const rules0 = await tableDump(db, "stage_rules");
      const audit0 = await count(db, "select 1 from audit_log");
      const r = await saveSlipThresholds(db, ctx, { values: { [bad.key]: bad.value }, idempotencyId: idem("slip"), nowMs: NOW });
      expect(r).toMatchObject({ ok: false, code: "invalid" });
      if (!r.ok) expect(r.message).toMatch(bad.range);
      expect(await tableDump(db, "stage_rules")).toBe(rules0);
      expect(await count(db, "select 1 from audit_log")).toBe(audit0);
    });
  }

  // @spec: prompts/BP-27-kit-pipeline-extras.md "saving recomputes flags from the stored deals without changing them"
  it("a shorter window flags a quiet deal at once, a longer one clears it; the deals themselves never change", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { cycle: "3_6m" }); // no-meeting window 14 days
    const quiet = await seedOpenDeal(db, ctx.ws, { domain: "quiet.example.com", lastMeetingDaysAgo: 10, nowMs: NOW });
    const noMeeting = (flags: Array<{ dealId: string; reason: string }>) => flags.filter((f) => f.dealId === quiet && /meeting/i.exec(f.reason) !== null);
    expect(noMeeting(await slipFlagsFor(db, ctx.ws, NOW))).toEqual([]);
    const deals0 = await tableDump(db, "deals");
    expect((await saveSlipThresholds(db, ctx, { values: { slip_no_meeting_days: 7 }, idempotencyId: idem("slip"), nowMs: NOW })).ok).toBe(true);
    const flagged = noMeeting(await slipFlagsFor(db, ctx.ws, NOW));
    expect(flagged).toHaveLength(1);
    expect(await tableDump(db, "deals")).toBe(deals0);
    expect((await saveSlipThresholds(db, ctx, { values: { slip_no_meeting_days: 30 }, idempotencyId: idem("slip"), nowMs: NOW })).ok).toBe(true);
    expect(noMeeting(await slipFlagsFor(db, ctx.ws, NOW))).toEqual([]);
    expect(await tableDump(db, "deals")).toBe(deals0);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "1–5 for close-date moves"
  it("close-date moves: a deal moved twice is flagged at 2, not at 3", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { cycle: "3_6m" }); // close-date moves 2
    const moved = await seedOpenDeal(db, ctx.ws, { domain: "moved.example.com", lastMeetingDaysAgo: 1, nowMs: NOW, closeDateChanges: 2 });
    const close = (flags: Array<{ dealId: string; reason: string }>) => flags.filter((f) => f.dealId === moved && /close/i.exec(f.reason) !== null);
    expect(close(await slipFlagsFor(db, ctx.ws, NOW))).toHaveLength(1);
    await saveSlipThresholds(db, ctx, { values: { slip_close_date_moves: 3 }, idempotencyId: idem("slip"), nowMs: NOW });
    expect(close(await slipFlagsFor(db, ctx.ws, NOW))).toEqual([]);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| SLIP.reset | \"Reset to defaults\" | Owner | Settings → Pipeline | Presses it | Defaults for the sales cycle shown | stage_rules reset; audit row | – |"
  it("Reset to defaults restores the sales cycle's values with an audit row", async () => {
    for (const cycle of ["lt_1m", "6m_plus"] as const) {
      db = await openMemoryDb();
      const ctx = await setUpWorkspace(db, { cycle });
      await saveSlipThresholds(db, ctx, { values: { slip_no_meeting_days: 45, slip_close_date_moves: 5 }, idempotencyId: idem("slip"), nowMs: NOW });
      const audit0 = await count(db, "select 1 from audit_log");
      expect((await resetSlipThresholds(db, ctx, { idempotencyId: idem("reset"), nowMs: NOW })).ok).toBe(true);
      const r = await rulesOf(db, ctx.ws);
      expect([r.meeting.value, r.moves.value, r.nextStep.value]).toEqual([
        SLIP_DEFAULTS[cycle].slip_no_meeting_days,
        SLIP_DEFAULTS[cycle].slip_close_date_moves,
        SLIP_DEFAULTS[cycle].slip_no_next_step_days,
      ]);
      expect(r.meeting.isJudgment).toBe(true);
      expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
      await db.close();
      db = null;
    }
  });

  // @spec: docs/design/PERMISSIONS.md "| Settings | Workspace mode, regions, slip thresholds | ✓ | ✓ | – | – |"
  it("the permissions map keeps the Admin rule for BP-32; v1 only the Owner edits (a non-Owner call is forbidden)", async () => {
    expect(can("owner", "edit_slip_thresholds")).toBe(true);
    expect(can("admin", "edit_slip_thresholds")).toBe(true);
    expect(can("member", "edit_slip_thresholds")).toBe(false);
    expect(can("viewer", "edit_slip_thresholds")).toBe(false);
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db);
    const r = await saveSlipThresholds(db, { ...ctx, role: "viewer" }, { values: { slip_no_meeting_days: 20 }, idempotencyId: idem("slip"), nowMs: NOW });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
  });
});
