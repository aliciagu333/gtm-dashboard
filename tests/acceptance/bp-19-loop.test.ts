// BP-19 acceptance (database): weekly jobs in the browser (D542), the weekly email to the founder
// only (D116), Keep / Undo and the canary (LG-4), auto-rollback (LG-5), the seed decision rule with
// deliverability first (F-S7-11), thresholds that apply next week (D543), the north-star tile
// (F-S7-09), lookalike seeds without suppressed people (LG-9) and the skeleton write (D541).
//
// Seams (D546):
//   @/lib/learning/weekly   weekKeyFor(ms, tz); runWeeklyJobs(db, { ws, nowMs, tz }) -> { ran, weekKey, reason? }
//   @/lib/learning/email    buildWeeklyEmail(db, { ws, weekKey, signedInEmail }) -> { to, subject, text, fields }
//   @/lib/learning/lessons  decideLesson(db, ctx, { lessonId, decision, nowMs }); lessonShare(db, lessonId);
//                           expireUndecided(db, { ws, nowMs }); applyRollbackCheck(db, { ws, lessonId, metrics, nowMs })
//   @/lib/learning/rules    RULES; runDecisionRules(db, { ws, nowMs, tz }); saveStageRule(db, ctx, { stage, key, value, nowMs, tz });
//                           ruleValueInForce(db, { ws, stage, key, atMs })
//   @/lib/learning/north    northStar(db, { ws }); saveNorthStarSettings(db, ctx, { meetingsTarget, accountCount })
//   @/lib/learning/seeds    lookalikeSeeds(db, { ws, suppression })
//   @/lib/learning/allocate assignSkeleton(db, { ws, sequenceId, stage, rng })
//   @/lib/learning/stats    pWorse(arm, baseline)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, wsOf } from "../support/drafting";
import { approverCtx, seedSequence, FOUNDER_EMAIL, count } from "../support/approval";
import { createFakeSuppression } from "../support/contracts/suppression";
import { DAY, addEvent, rng, seedLesson, seedWeek } from "../support/learning";
import { runWeeklyJobs, weekKeyFor } from "@/lib/learning/weekly";
import { buildWeeklyEmail } from "@/lib/learning/email";
import { decideLesson, lessonShare, expireUndecided, applyRollbackCheck } from "@/lib/learning/lessons";
import { RULES, runDecisionRules, saveStageRule, ruleValueInForce } from "@/lib/learning/rules";
import { northStar, saveNorthStarSettings } from "@/lib/learning/north";
import { lookalikeSeeds } from "@/lib/learning/seeds";
import { assignSkeleton } from "@/lib/learning/allocate";
import { pWorse } from "@/lib/learning/stats";
import { CANARY_MAX_SHARE } from "@/lib/learning/canary";

const TZ = "America/Los_Angeles";
// T0 is Thursday 2026-12-10 09:00 in TZ. Friday is Dec 11; the next Monday is Dec 14.
const FRI = Date.parse("2026-12-11T17:00:00Z");
const MON = Date.parse("2026-12-14T17:00:00Z");
const NEXT_MONDAY_MIDNIGHT = Date.parse("2026-12-14T08:00:00Z");

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SEED_RULE = () => {
  const r = RULES.find((x: { id: string }) => x.id === "seed_low_meetings");
  if (!r) throw new Error("RULES has no seed_low_meetings rule");
  return r as { id: string; stage: string; thresholdKey: string; prompt: string };
};

describe("weekly jobs run once per week, in the browser (D542)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given the app closed over Friday When it opens Monday Then the week's lessons are written once, and a second tab opening never writes them again; Given the weekly email When it is built Then its recipient is the signed-in founder and it contains counts and structured fields only (LG-3, D116)."
  it("not due on Thursday; closed over Friday runs once on Monday's open; two tabs at once and a reopen never write the week twice", async () => {
    db = await openMemoryDb();
    const { ws } = await seedWeek(db, { contacted: 60, meetings: 3 });
    expect(await runWeeklyJobs(db, { ws, nowMs: T0, tz: TZ })).toMatchObject({ ran: false });
    const wk = weekKeyFor(FRI, TZ);
    const [a, b] = await Promise.all([runWeeklyJobs(db, { ws, nowMs: MON, tz: TZ }), runWeeklyJobs(db, { ws, nowMs: MON, tz: TZ })]);
    expect([a.ran, b.ran].filter(Boolean)).toHaveLength(1);
    expect((a.ran ? a : b).weekKey).toBe(wk);
    const lessons = await count(db, "select * from lessons where workspace_id = $1", [ws]);
    const emails = await count(db, "select * from notifications_outbox where channel = 'email_self'");
    expect(emails).toBe(1);
    const again = await runWeeklyJobs(db, { ws, nowMs: MON + 3_600_000, tz: TZ });
    expect(again).toMatchObject({ ran: false, weekKey: wk });
    expect(await count(db, "select * from lessons where workspace_id = $1", [ws])).toBe(lessons);
    expect(await count(db, "select * from notifications_outbox where channel = 'email_self'")).toBe(1);
    const next = await runWeeklyJobs(db, { ws, nowMs: FRI + 7 * DAY, tz: TZ });
    expect(next.ran).toBe(true);
    expect(next.weekKey).not.toBe(wk);
  });

  // @spec: prompts/BP-19-learning-loop.md "Given the weekly email When it is built Then its recipient is the signed-in founder and it contains counts and structured fields only (LG-3, D116)."
  it("the weekly email goes to the signed-in founder only and holds counts, never prospect names, addresses or free text", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { personName: "Priya Prospectname" });
    await seedWeek(db, { contacted: 30, meetings: 2 });
    await addEvent(db, s.ws, {
      type: "reply",
      accountId: s.accountId,
      personId: s.personId,
      payload: { intent: "interested", human: true, text: "PROSPECT-FREE-TEXT-9 we use Zendesk" },
      atMs: T0 - DAY,
    });
    await runWeeklyJobs(db, { ws: s.ws, nowMs: FRI, tz: TZ });
    const email = await buildWeeklyEmail(db, { ws: s.ws, weekKey: weekKeyFor(FRI, TZ), signedInEmail: FOUNDER_EMAIL });
    expect(email.to.toLowerCase()).toBe(FOUNDER_EMAIL);
    const all = JSON.stringify(email);
    expect(all).not.toMatch(/PROSPECT-FREE-TEXT-9|Zendesk|Priya|Prospectname/);
    const people = await db.query<{ email: string }>("select email from people");
    for (const p of people.rows) expect(all.toLowerCase()).not.toContain(p.email.toLowerCase());
    expect(email.text).toMatch(/\d+ of \d+/);
    expect(email.text).toMatch(/Did last week's change work\?/);
    const notFounder = await buildWeeklyEmail(db, { ws: s.ws, weekKey: weekKeyFor(FRI, TZ), signedInEmail: null }).catch((e: Error) => e);
    expect(notFounder).toBeInstanceOf(Error);
  });
});

describe("Keep / Undo, canary and rollback (LG-4, LG-5)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given a proposed change Then it waits for the Owner's Keep, runs at canary ≤20%, and rolls back on its own if bounces exceed 1%, complaints reach 0.1% or the reject rate rises 15 points (LG-4, LG-5)."
  it("a change waits at canary; Keep expands it with an audit row; Undo reverts; only the Owner decides; 7 days of silence keeps it at canary", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const kept = await seedLesson(db, ws, { status: "canary" });
    const undone = await seedLesson(db, ws, { status: "canary", statement: "Shorter first emails: 3 meetings from 60 accounts vs 1 from 58 before" });
    const silent = await seedLesson(db, ws, { status: "canary", statement: "Ops leads first", proposedAtMs: T0 });
    for (const id of [kept, undone, silent]) expect(await lessonShare(db, id)).toBeLessThanOrEqual(CANARY_MAX_SHARE);

    const member = await decideLesson(db, approverCtx(ws, { role: "member" }), { lessonId: kept, decision: "keep", nowMs: T0 });
    expect(member).toMatchObject({ ok: false, code: "forbidden" });
    expect(await count(db, "select * from lesson_decisions")).toBe(0);

    const audits = await count(db, "select * from audit_log");
    expect((await decideLesson(db, approverCtx(ws), { lessonId: kept, decision: "keep", nowMs: T0 })).ok).toBe(true);
    expect((await decideLesson(db, approverCtx(ws), { lessonId: undone, decision: "undo", nowMs: T0 })).ok).toBe(true);
    const st = await db.query<{ id: string; status: string }>("select id, status from lessons");
    const byId = Object.fromEntries(st.rows.map((r) => [r.id, r.status]));
    expect(byId[kept]).toBe("kept");
    expect(byId[undone]).toBe("undone");
    expect(await lessonShare(db, kept)).toBeGreaterThan(CANARY_MAX_SHARE);
    expect(await lessonShare(db, undone)).toBe(0);
    expect(await count(db, "select * from lesson_decisions where decision in ('keep', 'undo')")).toBe(2);
    expect(await count(db, "select * from audit_log")).toBe(audits + 2);

    await expireUndecided(db, { ws, nowMs: T0 + 8 * DAY });
    expect((await db.query<{ status: string }>("select status from lessons where id = $1", [silent])).rows[0].status).toBe("canary");
    expect(await lessonShare(db, silent)).toBeLessThanOrEqual(CANARY_MAX_SHARE);
    expect(await count(db, "select * from lesson_decisions where lesson_id = $1", [silent])).toBe(0);
  });

  // @spec: prompts/BP-19-learning-loop.md "Given a lesson whose arm has P(worse) ≥0.9 versus the current default Then it is rolled back automatically and the Owner is told (LG-5)."
  it("P(worse) ≥0.9 rolls the change back on its own and tells the Owner; a complaint rate of 'no data' never rolls back", async () => {
    expect(pWorse({ successes: 2, trials: 200 }, { successes: 20, trials: 200 })).toBeGreaterThanOrEqual(0.9);
    expect(pWorse({ successes: 20, trials: 200 }, { successes: 20, trials: 200 })).toBeLessThan(0.9);
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const bad = await seedLesson(db, ws, { status: "kept" });
    const fine = await seedLesson(db, ws, { status: "kept", statement: "Ops leads first" });
    const ok = { bounceRate: 0.002, complaintRate: null, rejectRateDelta: 0, pWorse: 0.5 };
    expect(await applyRollbackCheck(db, { ws, lessonId: fine, metrics: ok, nowMs: T0 })).toMatchObject({ rollback: false });
    const r = await applyRollbackCheck(db, { ws, lessonId: bad, metrics: { ...ok, pWorse: 0.93 }, nowMs: T0 });
    expect(r).toMatchObject({ rollback: true, reasons: ["p_worse"] });
    const st = await db.query<{ id: string; status: string }>("select id, status from lessons");
    expect(Object.fromEntries(st.rows.map((x) => [x.id, x.status]))).toEqual({ [bad]: "rolled_back", [fine]: "kept" });
    const told = await db.query<{ type: string; channel: string }>("select type, channel from notifications_outbox where type like '%rollback%'");
    expect(told.rows.map((x) => x.channel)).toContain("in_app");
    expect(await count(db, "select * from audit_log where action like '%rollback%'")).toBe(1);
  });
});

describe("decision rules (F-S7-11)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given seed at 200 accounts with fewer than 2 meetings per 100 Then the prompt \"Change segment or angle, not wording\" fires, labelled with its source, after deliverability is checked (F-S7-11)."
  it("fires at 200 accounts with 3 meetings, labelled; not at 199 or at 4 meetings; deliverability flagged says 'Fix sending health first'", async () => {
    const rule = SEED_RULE();
    expect(rule.prompt).toBe("Change segment or angle, not wording");
    const run = async (o: Parameters<typeof seedWeek>[1]) => {
      db = await openMemoryDb();
      const { ws } = await seedWeek(db, o);
      const prompts = await runDecisionRules(db, { ws, nowMs: FRI, tz: TZ });
      await db.close();
      db = null;
      return prompts as Array<{ ruleId: string; text: string; sourceLabel: string }>;
    };
    const fired = (await run({ contacted: 200, meetings: 3 })).find((p) => p.ruleId === rule.id);
    expect(fired?.text).toBe("Change segment or angle, not wording");
    expect(fired?.sourceLabel).toMatch(/our estimate|source:/i);
    expect((await run({ contacted: 199, meetings: 0 })).some((p) => p.ruleId === rule.id)).toBe(false);
    expect((await run({ contacted: 200, meetings: 4 })).some((p) => p.ruleId === rule.id)).toBe(false);
    const flagged = await run({ contacted: 200, meetings: 3, bounces: 5 });
    const f = flagged.find((p) => p.ruleId === rule.id);
    expect(f?.text).toBe("Fix sending health first");
    expect(flagged.some((p) => p.text === "Change segment or angle, not wording")).toBe(false);
    expect(await run({ contacted: 0, meetings: 0 })).toEqual([]);
  });

  // @spec: prompts/BP-19-learning-loop.md "Given an edited threshold Then it takes effect next week (F-S7-11)."
  it("an edit on Thursday applies from the coming Monday in the founder's zone; Friday's run still uses the old value", async () => {
    const rule = SEED_RULE();
    db = await openMemoryDb();
    const { ws } = await seedWeek(db, { contacted: 200, meetings: 3 });
    const before = await ruleValueInForce(db, { ws, stage: "seed", key: rule.thresholdKey, atMs: T0 });
    expect(Number(before)).toBe(2);
    const audits = await count(db, "select * from audit_log");
    const saved = await saveStageRule(db, approverCtx(ws), { stage: "seed", key: rule.thresholdKey, value: 1, nowMs: T0, tz: TZ });
    expect(saved).toMatchObject({ ok: true });
    expect((saved as { data: { effectiveFromMs: number } }).data.effectiveFromMs).toBe(NEXT_MONDAY_MIDNIGHT);
    expect(await count(db, "select * from audit_log")).toBe(audits + 1);
    expect(Number(await ruleValueInForce(db, { ws, stage: "seed", key: rule.thresholdKey, atMs: FRI }))).toBe(2);
    expect(Number(await ruleValueInForce(db, { ws, stage: "seed", key: rule.thresholdKey, atMs: NEXT_MONDAY_MIDNIGHT }))).toBe(1);
    const fri = (await runDecisionRules(db, { ws, nowMs: FRI, tz: TZ })) as Array<{ ruleId: string }>;
    expect(fri.some((p) => p.ruleId === rule.id)).toBe(true);
    const nextFri = (await runDecisionRules(db, { ws, nowMs: FRI + 7 * DAY, tz: TZ })) as Array<{ ruleId: string }>;
    expect(nextFri.some((p) => p.ruleId === rule.id)).toBe(false);
  });
});

describe("north star (F-S7-09)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given the north-star tile Then it never shows a rate without its count (F-S7-09)."
  it("zero data says too early with counts; any % comes with 'N of M'; settings recalculate the target", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const empty = await northStar(db, { ws });
    expect(empty.text).toMatch(/0 of 0/);
    expect(empty.text).toMatch(/Too early to tell/);
    expect(empty.text).not.toMatch(/\d%/);
    await seedWeek(db, { contacted: 120, meetings: 6 });
    const t = await northStar(db, { ws });
    expect(t).toMatchObject({ meetings: 6, accounts: 120 });
    expect(t.text).toMatch(/6 of 120/);
    if (/%/.test(t.text)) expect(t.text).toMatch(/\d+ of \d+/);
    const s = await saveNorthStarSettings(db, approverCtx(ws), { meetingsTarget: 10, accountCount: 200 });
    expect(s.ok).toBe(true);
    expect((await northStar(db, { ws })).target).toMatchObject({ meetings: 10, accounts: 200 });
    await db.query("update workspaces set current_stage = 'pre_seed' where id = $1", [ws]);
    expect((await northStar(db, { ws })).metric).toBe("commitments");
  });
});

describe("lookalike seeds (LG-9)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given a suppressed person Then they are never used as a lookalike seed (LG-9)."
  it("a won account whose person is suppressed is never a lookalike seed; the other one is", async () => {
    db = await openMemoryDb();
    const a = await seedSequence(db, { domain: "won-one.example.com" });
    const b = await seedSequence(db, { domain: "won-two.example.com" });
    for (const s of [a, b]) await addEvent(db, s.ws, { type: "won", accountId: s.accountId, personId: s.personId, atMs: T0 - DAY });
    const suppression = createFakeSuppression();
    const email = (await db.query<{ email: string }>("select email from people where id = $1", [a.personId])).rows[0].email;
    await suppression.suppress(a.ws, { email }, "reply_opt_out");
    const seeds = (await lookalikeSeeds(db, { ws: a.ws, suppression })) as Array<{ accountId: string }>;
    expect(seeds.map((x) => x.accountId)).toEqual([b.accountId]);
  });
});

describe("the skeleton the allocator picked is stored with its probability (D541)", () => {
  // @spec: prompts/BP-19-learning-loop.md "Given the allocator with three skeletons Then each arm's chosen share is at least 10% (30% floor split three ways) and `sequences.arm_prob` equals the probability used; Given pre-seed Then one arm is offered and no wording test runs (F-S7-12)."
  it("assignSkeleton writes skeleton_id and arm_prob before drafting; pre-seed writes arm_prob 1", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const pick = await assignSkeleton(db, { ws: s.ws, sequenceId: s.sequenceId, stage: "seed", rng: rng(5) });
    const row = (await db.query<{ skeleton_id: string; arm_prob: number }>("select skeleton_id, arm_prob from sequences where id = $1", [s.sequenceId])).rows[0];
    expect(row.skeleton_id).toBe(pick.armId);
    expect(Number(row.arm_prob)).toBeCloseTo(pick.prob, 6);
    const p = await seedSequence(db, { domain: "pre.example.com" });
    const pre = await assignSkeleton(db, { ws: p.ws, sequenceId: p.sequenceId, stage: "pre_seed", rng: rng(5) });
    expect(pre).toMatchObject({ prob: 1, arms: 1 });
    expect(Number((await db.query<{ arm_prob: number }>("select arm_prob from sequences where id = $1", [p.sequenceId])).rows[0].arm_prob)).toBe(1);
  });
});
