// BP-19 acceptance (pure rules): event filters (LG-2, LG-3, LG-7), display tiers (F-S7-03), labels
// and apply rules (F-S7-05, F-S7-12), the volume/cap refusal (LG-1), canary and rollback (LG-4,
// LG-5), and allocation with the floor (F-S7-12, D541).
import { describe, expect, it } from "vitest";
import { countsForMessageQuality } from "@/lib/learning/filter";
import { displayRate, lessonLabel, canOfferLesson, canApplyComparison } from "@/lib/learning/stats";
import { checkProposal, LOCKED_FIELDS } from "@/lib/learning/guard";
import { rollbackCheck, CANARY_MAX_SHARE } from "@/lib/learning/canary";
import { chooseSkeleton, allocationShares, FLOOR_TOTAL } from "@/lib/learning/allocate";
import { rng } from "../support/learning";

describe("event filters (F-S7-01, LG-2, LG-3, LG-7)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given every event Then it has source, version and timestamp, and auto-replies, bounces, opt-outs and LinkedIn data never count toward message quality (F-S7-01, LG-2, LG-3)."
  it("only human positive replies, meetings, commitments, qualified opps and wins count; the rest never do", () => {
    const base = { source: "app", version: 1, atMs: 1, actorKind: "system" };
    const yes = [
      { ...base, type: "reply", payload: { intent: "interested", human: true } },
      { ...base, type: "reply", payload: { intent: "meeting_request", human: true } },
      { ...base, type: "meeting", payload: { kind: "held" } },
      { ...base, type: "commitment", payload: { rung: 2 } },
      { ...base, type: "qualified", payload: {} },
      { ...base, type: "won", payload: {} },
    ];
    const no = [
      { ...base, type: "reply", payload: { intent: "out_of_office", human: false } },
      { ...base, type: "reply", payload: { intent: "interested", human: false } },
      { ...base, type: "reply", payload: { intent: "unsubscribe", human: true } },
      { ...base, type: "deliverability", payload: { kind: "bounce" } },
      { ...base, type: "deliverability", payload: { kind: "unsubscribe" } },
      { ...base, type: "reply", payload: { intent: "interested", human: true, channel: "linkedin" } },
      { ...base, type: "reply", payload: { intent: "interested", human: true, source_text: "free text from the prospect" }, source: "prospect_text" },
      { ...base, type: "skip", payload: { reason: "wrong_fit" } },
      { ...base, type: "edit", payload: { editor_role: "member" } },
    ];
    for (const e of yes) expect(countsForMessageQuality(e), JSON.stringify(e)).toBe(true);
    for (const e of no) expect(countsForMessageQuality(e), JSON.stringify(e)).toBe(false);
    expect(() => countsForMessageQuality({ type: "reply", payload: { intent: "interested", human: true } } as never)).toThrow(/source|version|time/i);
  });
});

describe("display tiers (F-S7-03)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given n = 19, 20, 99 and 100 Then the display is counts + \"Too early to tell\", counts + range, counts + range, and % with range respectively (F-S7-03)."
  it("n = 19 / 20 / 99 / 100 and the 5-event floor", () => {
    const d19 = displayRate({ events: 6, trials: 19 });
    expect(d19).toMatchObject({ tier: "too_early", count: 6, denominator: 19 });
    expect(d19.text).toBe("6 of 19 · Too early to tell");
    for (const n of [20, 99]) {
      const d = displayRate({ events: 6, trials: n });
      expect(d.tier, String(n)).toBe("range");
      expect(d.text).toMatch(new RegExp(`^6 of ${n} · likely \\d+–\\d+%$`));
      expect(d.text).not.toMatch(/^\d+%/);
    }
    const d100 = displayRate({ events: 12, trials: 100 });
    expect(d100.tier).toBe("percent");
    expect(d100.text).toMatch(/^\d+(\.\d)?% \(likely \d+–\d+%\) · 12 of 100$/);
    expect(displayRate({ events: 4, trials: 300 }).tier).toBe("too_early");
  });
});

describe("labels and when a comparison can be used (F-S7-05, F-S7-12)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given a comparison below P 0.90 or below 40 per arm Then it cannot be applied; Given P 0.95 with a pre-registered comparison or a second-segment replication Then it can be offered as a lesson (F-S7-05)."
  it("below P 0.90 or 40 per arm cannot be applied; 0.95 pre-registered or replicated (at size) is a Lesson", () => {
    expect(canApplyComparison({ p: 0.89, perArm: 400 })).toBe(false);
    expect(canApplyComparison({ p: 0.97, perArm: 39 })).toBe(false);
    expect(canApplyComparison({ p: 0.9, perArm: 40 })).toBe(true);
    expect(lessonLabel({ p: 0.92, perArm: 60, preRegistered: false, replicated: false, neededPerArm: 750 })).toBe("directional");
    expect(lessonLabel({ p: 0.96, perArm: 760, preRegistered: true, replicated: false, neededPerArm: 750 })).toBe("lesson");
    expect(lessonLabel({ p: 0.96, perArm: 760, preRegistered: false, replicated: true, neededPerArm: 750 })).toBe("lesson");
    expect(lessonLabel({ p: 0.96, perArm: 760, preRegistered: false, replicated: false, neededPerArm: 750 })).toBe("directional");
    expect(lessonLabel({ p: 0.96, perArm: 10, preRegistered: true, replicated: false, neededPerArm: 750 })).toBe("too_early");
    expect(canOfferLesson("lesson")).toBe(true);
    expect(canOfferLesson("too_early")).toBe(false);
  });
});

describe("learning never raises volume or touches the rails (LG-1)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given a lesson that would raise volume, change a cap, window, gate or the bulk-approve bar When proposed Then it is refused and logged (LG-1)."
  it("refuses volume increases and every locked field; a reallocation within caps is allowed", () => {
    expect(LOCKED_FIELDS).toEqual(expect.arrayContaining(["daily_cap", "ramp", "send_window", "gate", "bulk_approve_bar", "threshold"]));
    for (const field of LOCKED_FIELDS) {
      const r = checkProposal({ field, from: 1, to: 2 });
      expect(r, field).toMatchObject({ ok: false, code: "LG-1" });
    }
    expect(checkProposal({ field: "batch_size", from: 40, to: 50 })).toMatchObject({ ok: false, code: "LG-1" });
    expect(checkProposal({ field: "segment_share", from: { a: 0.5, b: 0.5 }, to: { a: 0.7, b: 0.3 } }).ok).toBe(true);
    expect(checkProposal({ field: "batch_size", from: 40, to: 30 }).ok).toBe(true);
  });
});

describe("canary and rollback (LG-4, LG-5)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given a proposed change Then it waits for the Owner's Keep, runs at canary ≤20%, and rolls back on its own if bounces exceed 1%, complaints reach 0.1% or the reject rate rises 15 points (LG-4, LG-5)."
  it("canary ≤20%; each trigger rolls back with its reason; just under every trigger does not", () => {
    expect(CANARY_MAX_SHARE).toBeLessThanOrEqual(0.2);
    const ok = { bounceRate: 0.01, complaintRate: 0.0009, rejectRateDelta: 0.14, pWorse: 0.89 };
    expect(rollbackCheck(ok)).toEqual({ rollback: false, reasons: [] });
    expect(rollbackCheck({ ...ok, bounceRate: 0.0101 }).reasons).toEqual(["bounces"]);
    expect(rollbackCheck({ ...ok, complaintRate: 0.001 }).reasons).toEqual(["complaints"]);
    expect(rollbackCheck({ ...ok, rejectRateDelta: 0.15 }).reasons).toEqual(["owner_rejects"]);
    expect(rollbackCheck({ ...ok, pWorse: 0.9 }).reasons).toEqual(["p_worse"]);
    expect(rollbackCheck({ ...ok, complaintRate: null }).rollback).toBe(false);
  });
});

describe("allocation with the floor (F-S7-12, D541)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given the allocator with three skeletons Then each arm's chosen share is at least 10% (30% floor split three ways) and `sequences.arm_prob` equals the probability used; Given pre-seed Then one arm is offered and no wording test runs (F-S7-12)."
  it("each of 3 arms keeps ≥10% even when one dominates; the returned prob is the share used; pre-seed has one arm", () => {
    expect(FLOOR_TOTAL).toBe(0.3);
    const arms = [
      { id: "A", successes: 30, trials: 100 },
      { id: "B", successes: 1, trials: 100 },
      { id: "C", successes: 1, trials: 100 },
    ];
    const shares = allocationShares(arms, { draws: 4000, rng: rng(7) });
    for (const a of ["A", "B", "C"]) expect(shares[a], a).toBeGreaterThanOrEqual(0.1);
    expect(Object.values(shares as Record<string, number>).reduce((x, y) => x + y, 0)).toBeCloseTo(1, 5);
    const r = rng(11);
    const counts: Record<string, number> = { A: 0, B: 0, C: 0 };
    for (let i = 0; i < 3000; i++) {
      const c = chooseSkeleton({ arms, stage: "seed", rng: r, shares });
      counts[c.armId]++;
      expect(c.prob).toBe(shares[c.armId]);
    }
    for (const a of ["B", "C"]) expect(counts[a] / 3000, a).toBeGreaterThan(0.07);
    const pre = chooseSkeleton({ arms, stage: "pre_seed", rng: rng(3) });
    expect(pre).toEqual({ armId: "A", prob: 1, arms: 1 });
  });
});
