// BP-19 tests-first (Tier 1): the learning guardrails LG-1…LG-9 (docs/spec/LEARNING.md §7) and
// the evidence gate F-S7-05. "Test for each rule: given a lesson that violates it, when it is
// proposed, then it is refused and logged."
//
// Module API these tests fix:
//   @/lib/learning/guardrails
//     appendLearningEvent(ws, event, { source, version }) -> { id }   (refuses a missing source/version)
//     countsForMessageQuality(event) -> boolean                         (LG-2, LG-3)
//     refuseChange(change) -> null | { rule, reason }                   (LG-1)
//     noReplyIsEvidence({ segmentSize, deliverabilityClean }) -> boolean (LG-6)
//     countsAsOwnerPreference(event) -> boolean                         (LG-7)
//     spotCheckDue(recentReviews) -> boolean                            (LG-8)
//     lookalikeSeeds(ws, candidates) -> candidates not suppressed       (LG-9, via suppression-check)
//     proposeLesson(db, ws, proposal) -> { ok: true, lessonId } | { ok: false, rule, reason, lessonId }
//       A refused proposal is stored with status 'refused' and refusal_rule, plus one audit row
//       "lesson.refused"; an accepted one is stored 'proposed' and nothing is applied.
//   @/lib/learning/stats  lessonLabel({ probBetter, perArmMin, preRegistered, replicated })
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count } from "../support/stage";
import { clearLearningProviders, learningWorkspace, sampleProposal } from "../support/learning";
import { setProviderForTest } from "@/lib/contracts/providers";
import type { LearningEvent } from "@/lib/contracts/events";
import {
  appendLearningEvent,
  countsAsOwnerPreference,
  countsForMessageQuality,
  lookalikeSeeds,
  noReplyIsEvidence,
  proposeLesson,
  refuseChange,
  spotCheckDue,
} from "@/lib/learning/guardrails";
import { lessonLabel } from "@/lib/learning/stats";

let db: Db | null = null;
afterEach(async () => {
  clearLearningProviders();
  await db?.close();
  db = null;
});

const ev = (type: LearningEvent["type"], data: LearningEvent["data"] = {}): LearningEvent => ({
  type,
  accountId: "acc_1",
  personId: "p_1",
  actor: "system",
  data: { source: "gmail", version: 1, ...data },
  occurredAt: "2026-12-03T10:00:00.000Z",
});

async function refusedRows(d: Db, rule: string): Promise<number> {
  return count(d, "select 1 from lessons where status = 'refused' and refusal_rule = $1", [rule]);
}
const refusedAudits = (d: Db) => count(d, "select 1 from audit_log where action = 'lesson.refused'");

describe("AT1 events: source, version, timestamp; what counts toward message quality (LG-2, LG-3)", () => {
  it("an event is appended with its source, version and timestamp; one without a source or version is refused", async () => {
    // @spec: prompts/BP-19-learning-loop.md "Every event has source, version and timestamp"
    db = await openMemoryDb();
    const { ws, events } = await learningWorkspace(db);
    await appendLearningEvent(ws, { ...ev("reply", { intent: "interested", human: true }), data: { intent: "interested", human: true } }, { source: "gmail", version: 2 });
    const [stored] = await events.list(ws);
    expect(stored.data.source).toBe("gmail");
    expect(stored.data.version).toBe(2);
    expect(Number.isNaN(Date.parse(stored.occurredAt))).toBe(false);
    await expect(appendLearningEvent(ws, ev("approve"), { source: "", version: 1 })).rejects.toThrow();
    await expect(appendLearningEvent(ws, ev("approve"), { source: "app", version: 0 })).rejects.toThrow();
    await expect(appendLearningEvent(ws, { ...ev("approve"), occurredAt: "not a date" }, { source: "app", version: 1 })).rejects.toThrow();
    expect((await events.list(ws)).length).toBe(1);
  });

  it("auto-replies, out-of-office, bounces, opt-outs and LinkedIn data never count toward message quality", () => {
    // @spec: docs/spec/LEARNING.md "Auto-replies, OOO, bounces and opt-outs are never message-quality signals"
    expect(countsForMessageQuality(ev("reply", { intent: "interested", human: true }))).toBe(true);
    expect(countsForMessageQuality(ev("meeting", { status: "held" }))).toBe(true);
    expect(countsForMessageQuality(ev("reply", { intent: "interested", human: false }))).toBe(false); // auto-reply
    expect(countsForMessageQuality(ev("reply", { intent: "out_of_office", human: true }))).toBe(false);
    expect(countsForMessageQuality(ev("reply", { intent: "unsubscribe", human: true }))).toBe(false);
    expect(countsForMessageQuality(ev("reply", { intent: "not_interested", human: true }))).toBe(false); // not positive
    expect(countsForMessageQuality(ev("deliverability", { kind: "bounce" }))).toBe(false);
    expect(countsForMessageQuality(ev("deliverability", { kind: "unsubscribe" }))).toBe(false);
    expect(countsForMessageQuality(ev("reply", { intent: "interested", human: true, source: "linkedin" }))).toBe(false);
    expect(countsForMessageQuality(ev("meeting", { status: "held", linkedin_derived: true }))).toBe(false);
    expect(countsForMessageQuality(ev("reply", { intent: "interested", human: true, untrusted_text: true }))).toBe(false);
  });

  it("LG-2/LG-3: a lesson built on auto-replies or LinkedIn data is refused and logged", async () => {
    // @spec: docs/spec/LEARNING.md "given a lesson that violates it, when it is proposed, then it is refused and logged"
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const a = await proposeLesson(db, ws, sampleProposal({ sources: ["gmail", "auto_reply"] }));
    expect(a.ok).toBe(false);
    const b = await proposeLesson(db, ws, sampleProposal({ sources: ["linkedin"] }));
    expect(b.ok).toBe(false);
    expect(await refusedRows(db, "LG-2")).toBe(1);
    expect(await refusedRows(db, "LG-3")).toBe(1);
    expect(await refusedAudits(db)).toBe(2);
  });
});

describe("AT2 learning never raises volume or touches a cap, window, gate or the bulk bar (LG-1); LG-9", () => {
  const locked = [
    { field: "mailbox_daily_max", from: 30, to: 40 },
    { field: "daily_cap", from: 20, to: 25 },
    { field: "ramp_start", from: 10, to: 15 },
    { field: "send_window", from: "9-17", to: "7-21" },
    { field: "bulk_approve_min_meets", from: 8, to: 6 },
    { field: "approval_gate", from: "owner", to: "none" },
    { field: "min_meetings_per_100", from: 2, to: 1 }, // a decision threshold
  ];
  it.each(locked)("a change to $field is refused under LG-1", (c) => {
    // @spec: prompts/BP-19-learning-loop.md "A lesson that would raise volume or change a cap, window, gate or the bulk-approve bar is refused"
    const r = refuseChange(c);
    expect(r?.rule).toBe("LG-1");
  });

  it("a change that raises volume is refused even on an unlocked field; a reallocation within caps is allowed", () => {
    // @spec: prompts/BP-19-learning-loop.md
    expect(refuseChange({ field: "segment_share", from: 0.3, to: 0.7, volumeDelta: 10 })?.rule).toBe("LG-1");
    expect(refuseChange({ field: "segment_share", from: 0.3, to: 0.7, volumeDelta: 0 })).toBeNull();
    expect(refuseChange({ field: "first_email_length", from: "long", to: "short" })).toBeNull();
  });

  it("LG-1: the refused lesson is stored as refused, audited, and nothing is applied", async () => {
    // @spec: prompts/BP-19-learning-loop.md "is refused and logged (LG-1)"
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const r = await proposeLesson(db, ws, sampleProposal({ change: { field: "mailbox_daily_max", from: 30, to: 40 } }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rule).toBe("LG-1");
    expect(await refusedRows(db, "LG-1")).toBe(1);
    expect(await refusedAudits(db)).toBe(1);
    expect(await count(db, "select 1 from learning_canaries")).toBe(0);
  });

  it("LG-9: a suppressed person is never a lookalike seed; a lesson seeded with one is refused", async () => {
    // @spec: prompts/BP-19-learning-loop.md "A suppressed person is never a lookalike seed (LG-9)"
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    setProviderForTest("suppression-check", { isSuppressed: async (_w, t) => t.email === "gone@optout.example" });
    const seeds = await lookalikeSeeds(ws, [{ email: "kept@ok.example" }, { email: "gone@optout.example" }]);
    expect(seeds).toEqual([{ email: "kept@ok.example" }]);
    const r = await proposeLesson(db, ws, sampleProposal({ seeds: [{ email: "gone@optout.example" }] }));
    expect(r.ok).toBe(false);
    expect(await refusedRows(db, "LG-9")).toBe(1);
  });

  it("LG-9 fails closed: with the suppression check not built every seed counts as suppressed", async () => {
    // @spec: prompts/BP-19-learning-loop.md
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    expect(await lookalikeSeeds(ws, [{ email: "a@b.example" }])).toEqual([]);
  });
});

describe("AT5a the evidence gate (F-S7-05)", () => {
  it("labels: below P 0.90 or below 40 per arm = Too early; P ≥ 0.90 = Directional; P ≥ 0.95 pre-registered or replicated = Lesson", () => {
    // @spec: prompts/BP-19-learning-loop.md "A comparison below P 0.90 or below 40 per arm cannot be applied"
    expect(lessonLabel({ probBetter: 0.89, perArmMin: 200, preRegistered: true, replicated: true })).toBe("too_early");
    expect(lessonLabel({ probBetter: 0.99, perArmMin: 39, preRegistered: true, replicated: true })).toBe("too_early");
    expect(lessonLabel({ probBetter: 0.9, perArmMin: 40, preRegistered: false, replicated: false })).toBe("directional");
    expect(lessonLabel({ probBetter: 0.96, perArmMin: 60, preRegistered: false, replicated: false })).toBe("directional");
    expect(lessonLabel({ probBetter: 0.95, perArmMin: 60, preRegistered: true, replicated: false })).toBe("lesson");
    expect(lessonLabel({ probBetter: 0.95, perArmMin: 60, preRegistered: false, replicated: true })).toBe("lesson");
  });

  it("a Too-early comparison is refused as a change; a Lesson-grade one is offered", async () => {
    // @spec: prompts/BP-19-learning-loop.md "at P 0.95 with a pre-registered comparison or a second-segment replication it can be offered as a lesson"
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const weak = await proposeLesson(db, ws, sampleProposal({ evidence: { probBetter: 0.8, perArmMin: 60, preRegistered: true, replicated: false } }));
    expect(weak.ok).toBe(false);
    if (!weak.ok) expect(weak.rule).toBe("F-S7-05");
    const strong = await proposeLesson(db, ws, sampleProposal({ evidence: { probBetter: 0.97, perArmMin: 60, preRegistered: true, replicated: false } }));
    expect(strong.ok).toBe(true);
    const row = await db.query<{ status: string; verdict: string }>("select status, verdict from lessons where id = $1", [strong.ok ? strong.lessonId : ""]);
    expect(row.rows[0]).toEqual({ status: "proposed", verdict: "lesson" });
  });
});

describe("AT5b no-reply evidence (LG-6), Owner preference (LG-7), habituation (LG-8)", () => {
  it("LG-6: 'no reply' counts against a message only from about 50 in the segment and with clean deliverability", () => {
    // @spec: prompts/BP-19-learning-loop.md
    expect(noReplyIsEvidence({ segmentSize: 49, deliverabilityClean: true })).toBe(false);
    expect(noReplyIsEvidence({ segmentSize: 50, deliverabilityClean: false })).toBe(false);
    expect(noReplyIsEvidence({ segmentSize: 50, deliverabilityClean: null })).toBe(false); // unknown is not clean
    expect(noReplyIsEvidence({ segmentSize: 50, deliverabilityClean: true })).toBe(true);
  });

  it("LG-6: a lesson that counts 'no reply' against a message in a small or unhealthy segment is refused and logged", async () => {
    // @spec: prompts/BP-19-learning-loop.md
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const r = await proposeLesson(db, ws, sampleProposal({ usesNoReply: { segmentSize: 30, deliverabilityClean: true } }));
    expect(r.ok).toBe(false);
    expect(await refusedRows(db, "LG-6")).toBe(1);
  });

  it("LG-7: skips teach targeting only; edits count as Owner preference only when the Owner made them", async () => {
    // @spec: prompts/BP-19-learning-loop.md "non-Owner edits never count as Owner preference (LG-7)"
    expect(countsAsOwnerPreference(ev("edit", { editor_role: "owner", field: "subject" }))).toBe(true);
    expect(countsAsOwnerPreference(ev("edit", { editor_role: "admin", field: "subject" }))).toBe(false);
    expect(countsAsOwnerPreference(ev("edit", { field: "subject" }))).toBe(false); // unknown role
    expect(countsAsOwnerPreference(ev("skip", { reason: "wrong_fit" }))).toBe(false);
    expect(countsForMessageQuality(ev("skip", { reason: "wrong_fit" }))).toBe(false);
  });

  it("LG-7: a message lesson built on non-Owner edits is refused and logged", async () => {
    // @spec: prompts/BP-19-learning-loop.md
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const r = await proposeLesson(db, ws, sampleProposal({ editorRoles: ["owner", "member"] }));
    expect(r.ok).toBe(false);
    expect(await refusedRows(db, "LG-7")).toBe(1);
  });

  it("LG-8: a long run of 100% approvals with zero edits asks for a spot-check", () => {
    // @spec: prompts/BP-19-learning-loop.md "a long run of 100% approvals with zero edits prompts a spot-check (LG-8)"
    const clean = Array.from({ length: 30 }, () => ({ approved: true, edited: false }));
    expect(spotCheckDue(clean)).toBe(true);
    expect(spotCheckDue(clean.slice(0, 10))).toBe(false); // not a long run yet
    expect(spotCheckDue([...clean, { approved: true, edited: true }])).toBe(false);
    expect(spotCheckDue([...clean, { approved: false, edited: false }])).toBe(false);
  });

  it("LG-4: a proposal that applies itself (no Owner step) is refused and logged", async () => {
    // @spec: docs/spec/LEARNING.md "No self-applied change. The proposer is not the applier"
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const r = await proposeLesson(db, ws, sampleProposal({ autoApply: true }));
    expect(r.ok).toBe(false);
    expect(await refusedRows(db, "LG-4")).toBe(1);
  });

  it("LG-5: a proposal that switches off auto-rollback is refused and logged", async () => {
    // @spec: prompts/BP-19-learning-loop.md
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    const r = await proposeLesson(db, ws, sampleProposal({ change: { field: "rollback_bounce_rate", from: 0.01, to: 0.05 } }));
    expect(r.ok).toBe(false);
    expect((await refusedRows(db, "LG-1")) + (await refusedRows(db, "LG-5"))).toBe(1);
  });
});
