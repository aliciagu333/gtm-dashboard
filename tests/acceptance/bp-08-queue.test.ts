// BP-08 acceptance (pure parts): the mixed list, queue sizing against the time budget and today's
// send cap, progress words, the edit-rate nudge, stage variants and Today's section rules.
import { describe, expect, it } from "vitest";
import { buildQueue, ITEM_SECONDS } from "@/lib/queue/build";
import { progressLine } from "@/lib/queue/progress";
import { editRateNudge } from "@/lib/queue/nudge";
import { cardVariant } from "@/lib/queue/variants";
import { todaySections } from "@/lib/today/sections";
import { QUEUE_NOTE } from "@/lib/queue/copy";
import { items } from "../support/queue";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-10T17:00:00Z");

describe("BP-08 the deck is one mixed list (F-S3-06)", () => {
  // @spec: prompts/BP-08-review-queue.md "Given a mixed queue Then drafts, replies, briefs and LinkedIn items appear in one list sorted by recommendation"
  it("drafts, replies, briefs and LinkedIn items sit in one list, sorted by recommendation", () => {
    const q = buildQueue(items({ draft: 3, reply: 2, brief: 1, linkedin: 2 }), { minutesPerDay: 60, sendCapLeft: 30 });
    expect(new Set(q.items.map((i) => i.kind))).toEqual(new Set(["draft", "reply", "brief", "linkedin"]));
    const recs = q.items.map((i) => i.recommendation);
    expect(recs).toEqual([...recs].sort((a, b) => b - a));
  });
});

describe("BP-08 queue sizing (F-S3-10, F-S1-10)", () => {
  // @spec: prompts/BP-08-review-queue.md "Given a cap of 10 sends left and a 10-minute budget When the queue is built Then it never holds more than fits both"
  it("never holds more than the time budget or today's send cap allows", () => {
    expect(ITEM_SECONDS).toMatchObject({ draft: 20, reply: 60, brief: 120 });
    const all = items({ draft: 40, reply: 5, brief: 3 });
    const q = buildQueue(all, { minutesPerDay: 10, sendCapLeft: 10 });
    const seconds = q.items.reduce((s, i) => s + ITEM_SECONDS[i.kind], 0);
    expect(seconds).toBeLessThanOrEqual(600);
    expect(q.items.filter((i) => i.kind === "draft").length).toBeLessThanOrEqual(10);
    expect(q.heldBack).toBe(all.length - q.items.length);
    const capOnly = buildQueue(items({ draft: 40 }), { minutesPerDay: 60, sendCapLeft: 4 });
    expect(capOnly.items).toHaveLength(4);
    expect(buildQueue(items({ draft: 5 }), { minutesPerDay: 10, sendCapLeft: 0 }).items).toEqual([]);
  });

  // @spec: prompts/BP-08-review-queue.md "generation throttled to what fits"
  it("says how many drafts to generate next: only what fits", () => {
    const q = buildQueue(items({ draft: 2 }), { minutesPerDay: 10, sendCapLeft: 10 });
    expect(q.generateMore).toBe(8); // 10 minutes fits 30 drafts, the cap leaves 10, 2 are ready
  });
});

describe("BP-08 progress and nudge", () => {
  // @spec: prompts/BP-08-review-queue.md "Given 20 items When 12 verdicts are given Then the bar reads \"12 of 20 reviewed\""
  it("reads '12 of 20 reviewed'", () => {
    expect(progressLine(12, 20)).toBe("12 of 20 reviewed");
  });

  // @spec: prompts/BP-08-review-queue.md "Given accept-as-is rising and edits falling over 2+ weeks of review_actions Then the nudge fires"
  it("fires when accept-as-is rises and edits fall over 2+ weeks, not on one noisy week", () => {
    const rows = (week: number, approve: number, edit: number) => [
      ...Array.from({ length: approve }, (_, i) => ({ action: "approve" as const, edited: false, at: T0 - (3 - week) * 7 * DAY + i })),
      ...Array.from({ length: edit }, (_, i) => ({ action: "edit" as const, edited: true, at: T0 - (3 - week) * 7 * DAY + 1000 + i })),
    ];
    const rising = [...rows(0, 5, 10), ...rows(1, 8, 7), ...rows(2, 12, 3)];
    expect(editRateNudge(rising, { nowMs: T0, seenUntilMs: null }).show).toBe(true);
    const oneWeek = rows(2, 12, 3);
    expect(editRateNudge(oneWeek, { nowMs: T0, seenUntilMs: null }).show).toBe(false);
    expect(editRateNudge(rising, { nowMs: T0, seenUntilMs: T0 + 14 * DAY }).show).toBe(false);
  });

  // @spec: prompts/BP-08-review-queue.md "Given the queue Then the \"AI can be wrong on facts\" note is visible"
  it("the queue carries the 'AI can be wrong on facts' note", () => {
    expect(QUEUE_NOTE).toMatch(/AI can be wrong on facts/);
  });
});

describe("BP-08 stage variants (F-S3-19)", () => {
  // @spec: prompts/BP-08-review-queue.md "Given pre-seed, seed and Series A+ fixtures Then each card renders its stage variant, and a regulated workspace shows \"Compliance not verified\""
  it("each stage gets its variant; regulated shows 'Compliance not verified'", () => {
    const pre = cardVariant({ stage: "pre_seed", regulated: false, requiredMet: 3, requiredTotal: 3, contacts: 1 });
    expect(pre.chips).toContain("Required 3 of 3");
    expect(pre.sections).toContain("What argues against");
    const seed = cardVariant({ stage: "seed", regulated: false, requiredMet: 2, requiredTotal: 2, contacts: 2 });
    expect(seed.sections).toEqual(expect.arrayContaining(["contacts", "proof"]));
    const a = cardVariant({ stage: "series_a_plus", regulated: true, requiredMet: 2, requiredTotal: 2, contacts: 4, tier: "1" });
    expect(a.chips).toEqual(expect.arrayContaining(["Tier 1", "Compliance not verified"]));
    expect(a.sections).toEqual(expect.arrayContaining(["contact stack", "buying group"]));
  });
});

describe("BP-08 Today sections (SCREENS_SPEC §1)", () => {
  // @spec: docs/design/SCREENS_SPEC.md "A section is hidden when it is empty, except Needs you, which shows \"All clear\" when there is nothing in it."
  it("keeps the SCREENS_SPEC order, hides empty sections, and Needs you says 'All clear'", () => {
    const empty = todaySections({ blockers: [], hoursAway: 1, needs: { replies: 0, linkedin: 0, next24h: 0, approve: 0 }, asks: [], deck: 0, deals: 0, lastWeek: false });
    expect(empty.map((s) => s.id)).toEqual(["header", "needs", "status"]);
    expect(empty.find((s) => s.id === "needs")!.text).toBe("All clear");
    const full = todaySections({ blockers: ["x"], hoursAway: 5, needs: { replies: 1, linkedin: 2, next24h: 1, approve: 5 }, asks: Array(7).fill({}), deck: 4, deals: 1, lastWeek: true });
    expect(full.map((s) => s.id)).toEqual(["header", "blockers", "since", "needs", "asks", "deck", "deals", "lastweek", "status"]);
    expect(full.find((s) => s.id === "asks")!.count).toBe(5); // at most 5 asks a day
    const needs = full.find((s) => s.id === "needs")!;
    expect(needs.cells!.filter((c) => c.doFirst)).toHaveLength(1);
    expect(needs.cells![0].id).toBe("replies");
  });
});
