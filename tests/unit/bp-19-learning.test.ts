// BP-19 Tier 2 (written with the code, D197): display tiers (AT6), allocator floor (AT8),
// weekly job once per week (AT9), the seed decision rule and thresholds next Monday (AT10),
// north-star counts (AT11), UI-70 locale.
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem } from "../support/stage";
import { addAccounts, seedFirstTouches } from "../support/accounts";
import { clearLearningProviders, learningWorkspace } from "../support/learning";
import { displayTier, posteriorSummary, probBetter, compareWord, countOf } from "@/lib/learning/stats";
import { armProbabilities, chooseSkeleton } from "@/lib/learning/allocator";
import { runWeeklyLearning } from "@/lib/learning/weekly";
import { evaluateStageRules, thresholdsInForce } from "@/lib/learning/rules";
import { computeNorthStar, saveNorthStarSettings, northStarSettings } from "@/lib/learning/north-star";
import { saveDefaults } from "@/lib/stage/actions";
import { weekRange, weekKey } from "@/lib/learning/period";

let db: Db | null = null;
afterEach(async () => {
  clearLearningProviders();
  await db?.close();
  db = null;
});

const TZ = "America/Los_Angeles";

describe("AT6 display tiers (F-S7-03)", () => {
  it("n = 19, 20, 99, 100: too early, range, range, % with range — always with counts", () => {
    const at = (n: number) => posteriorSummary({ trials: n, events: Math.max(5, Math.round(n / 10)) });
    expect(at(19).display.tier).toBe("too_early");
    expect(at(19).display.text).toMatch(/of 19 · Too early to tell/);
    expect(at(20).display.tier).toBe("range");
    expect(at(20).display.text).not.toMatch(/^\d+%/);
    expect(at(99).display.tier).toBe("range");
    expect(at(100).display.tier).toBe("percent");
    expect(at(100).display.text).toMatch(/\d+ of 100/);
    expect(displayTier(200, 4)).toBe("too_early"); // fewer than 5 events
  });
  it("the 90% range brackets the mean; comparisons use three words", () => {
    const s = posteriorSummary({ trials: 200, events: 12 });
    expect(s.low90).toBeLessThan(s.mean);
    expect(s.high90).toBeGreaterThan(s.mean);
    expect(compareWord(probBetter({ trials: 200, events: 4 }, { trials: 200, events: 20 }))).toBe("ahead");
    expect(compareWord(probBetter({ trials: 200, events: 20 }, { trials: 200, events: 4 }))).toBe("behind");
    expect(compareWord(probBetter({ trials: 50, events: 3 }, { trials: 50, events: 3 }))).toBe("no clear difference");
  });
  it("UI-70: counts follow the founder's locale", () => {
    expect(countOf(1234, 5678, "de-DE")).toBe("1.234 of 5.678");
    expect(countOf(1234, 5678, "en-US")).toBe("1,234 of 5,678");
  });
});

describe("AT8 allocation (D541)", () => {
  it("three skeletons: every arm keeps at least 10% even when one is far ahead; probabilities sum to 1", () => {
    const p = armProbabilities([
      { id: "A", trials: 300, successes: 30 },
      { id: "B", trials: 300, successes: 3 },
      { id: "C", trials: 300, successes: 2 },
    ]);
    for (const v of Object.values(p)) expect(v).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(Object.values(p).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    expect(p.A).toBeGreaterThan(p.B);
  });
  it("the arm_prob returned is the probability used; pre-seed offers one arm", () => {
    const arms = [
      { id: "A", trials: 100, successes: 10 },
      { id: "B", trials: 100, successes: 5 },
      { id: "C", trials: 100, successes: 5 },
    ];
    const probs = armProbabilities(arms);
    const pick = chooseSkeleton({ stage: "seed", arms, rand: () => 0 });
    expect(pick.armProb).toBeCloseTo(probs[pick.skeletonId], 10);
    expect(chooseSkeleton({ stage: "pre_seed", arms, rand: () => 0.99 })).toEqual({ skeletonId: "A", armProb: 1 });
  });
});

describe("AT9 weekly job runs once (D542)", () => {
  it("closed over Friday, opened Monday: the week is written once; a second tab and a reopen never write it again", async () => {
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const monday = Date.parse("2026-12-07T17:00:00.000Z");
    const [a, b] = await Promise.all([
      runWeeklyLearning(db, ws, { nowMs: monday, tz: TZ, stage: "seed" }),
      runWeeklyLearning(db, ws, { nowMs: monday, tz: TZ, stage: "seed" }),
    ]);
    expect([a.ran, b.ran].filter(Boolean)).toHaveLength(1);
    expect(a.week).toBe("2026-W49"); // the week that ended, not the new one
    expect((await runWeeklyLearning(db, ws, { nowMs: monday + 3_600_000, tz: TZ, stage: "seed" })).ran).toBe(false);
    expect(await count(db, "select 1 from learning_weeks where job = 'lessons'")).toBe(1);
  });
});

describe("AT10 the seed rule and thresholds in force (D543)", () => {
  const metrics = {
    accountsContacted: 200,
    positiveReplies: 2,
    replies: 4,
    meetingsHeld: 3,
    commitmentsRung2: 0,
    interviewsNoNewNeedInARow: 0,
    qualified: 1,
    won: 0,
    opps: 1,
    stage1: 0,
    coverageShortWeeks: 0,
  };
  it("200 accounts, under 2 meetings per 100: 'Change segment or angle, not wording', with its source, after deliverability", () => {
    const fired = evaluateStageRules({ stage: "seed", metrics, deliverabilityClean: true });
    const r = fired.find((x) => x.ruleKey === "seed_low_meetings");
    expect(r?.message).toBe("Change segment or angle, not wording");
    expect(r?.source).toBe("our estimate");
    const dirty = evaluateStageRules({ stage: "seed", metrics, deliverabilityClean: null }).find((x) => x.ruleKey === "seed_low_meetings");
    expect(dirty?.message).toBe("Fix sending health first");
    expect(evaluateStageRules({ stage: "seed", metrics: { ...metrics, accountsContacted: 199 }, deliverabilityClean: true }).some((x) => x.ruleKey === "seed_low_meetings")).toBe(false);
  });
  it("an edited threshold applies from next Monday", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db, "seed");
    const r = await saveDefaults(db, ctx, { edit: { kind: "rule", key: "min_meetings_per_100", value: 1 }, idempotencyId: idem("rule") });
    expect(r.ok).toBe(true);
    const now = Date.now(); // eslint-disable-line no-restricted-syntax -- the edit's created_at is the real clock
    const thisWeek = weekRange(weekKey(now, TZ), TZ);
    const nextWeek = weekRange(weekKey(thisWeek.endMs, TZ), TZ);
    expect((await thresholdsInForce(db, ws, "seed", thisWeek.startMs)).min_meetings_per_100.value).toBe(2);
    expect((await thresholdsInForce(db, ws, "seed", nextWeek.startMs)).min_meetings_per_100.value).toBe(1);
  });
  it("the weekly job writes the rule prompt from first-touched accounts", async () => {
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db, "seed");
    const ids = await addAccounts(db, ctx, 200, null, "acc");
    await seedFirstTouches(db, ws, ids, 200);
    await runWeeklyLearning(db, ws, { nowMs: Date.parse("2026-12-11T20:00:00.000Z"), tz: TZ, stage: "seed", deliverabilityClean: true });
    expect(await count(db, "select 1 from lessons where kind = 'rule_prompt' and rule_key = 'seed_low_meetings' and status = 'proposed'")).toBe(1);
  });
});

describe("AT11 north star (F-S7-09)", () => {
  it("never a rate without its count; settings save and read back", async () => {
    const ns = computeNorthStar({
      stage: "seed",
      contacted: 60,
      events: [
        { type: "qualified", accountId: "a1", data: {} },
        { type: "qualified", accountId: "a2", data: {} },
        { type: "won", accountId: "a1", data: {} },
      ],
      target: 10,
      accountCount: 500,
    });
    expect(ns.text).toMatch(/2 of 60/);
    expect(ns.rows.find((r) => r.measure === "Deals won")?.value).toBe("1");
    expect(ns.rows.every((r) => !/\d\s*%/.test(r.value) || /\d+ of \d+/.test(r.value))).toBe(true);
    db = await openMemoryDb();
    const { ctx, ws } = await learningWorkspace(db);
    expect((await saveNorthStarSettings(db, ctx, { target: 10, accountCount: 500, idempotencyId: idem("ns") })).ok).toBe(true);
    expect(await northStarSettings(db, ws)).toEqual({ target: 10, accountCount: 500 });
    expect((await saveNorthStarSettings(db, ctx, { target: -1, accountCount: 500, idempotencyId: idem("ns") })).ok).toBe(false);
  });
});
