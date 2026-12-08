// BP-27 acceptance (tests-first, moved verbatim from bp-27-slip-thresholds.test.ts, D606): the slip
// flags recompute from the stored deals after an edit. They read BP-18's flags (src/lib/pipeline/
// board.ts loadBoard), which is not merged yet: this file is in tests/ci-exclusions.json
// needsProvider (provider BP-18) and runs on main once BP-18 is passing.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, idem, setUpWorkspace, seedOpenDeal, slipFlagsFor, tableDump } from "../support/kit-extras";
import { saveSlipThresholds } from "@/lib/pipeline/slip-settings";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const NOW = T0;

describe("slip-threshold editing recomputes the flags (F-S6-08 Should)", () => {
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

});
