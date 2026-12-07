// BP-24 tests-first (tests-ahead draft): tip of the day (F-S1-14, D573) and the review helpers:
// likely-edit highlights (F-S3-05, D574), "today ~12 min" (F-S3-08), the Rejected view (F-S3-12),
// the review-health panel (F-S3-13b) and the diff from the most similar approved draft (F-S3-16).
// CI checks tip structure only and never fetches a source; `pnpm tips:check` (hand-run, online)
// marks a dead source `hidden`.
//
// Module API these tests fix for the builder:
//   @/lib/tips/library  TIPS: { id, type, text, sourceLabel, url, date, tier, hidden }[]  (generated from docs/content/TIPS.md)
//                       NEEDS_YOU_ORDER = ["replies", "linkedin", "next24h", "approve"]  (SCREENS_SPEC §1 urgency order)
//   @/lib/tips/pick     topNeedsYouType(counts) -> type | null; pickTip({ type, shown: { id, atMs }[], nowMs, tips? }) -> tip | null
//   @/lib/tips/today    todayTip(db, ws, { nowMs }) -> null (tips off) | { tip, needsYouType, personName? }
//                       setTipsEnabled(db, ctx, { enabled, idempotencyId })  (runAction)
//   @/lib/review/highlights  likelyEditSpans(text) -> { start, end, kind: "name" | "number" | "claim" }[]
//   @/lib/review/estimate    reviewEstimate({ pending, recentSeconds }) -> { minutes, label }
//   @/lib/review/rejected    listRejected(db, ws, { reason? }) -> { subjectId, reason, atMs }[]  (BP-08 skips with a reason)
//   @/lib/review/health      reviewHealth(db, ws, { viewerRole, viewerIsSubject }) -> null | { acceptPct, editPct, rejectPct,
//                              secondsPerReview, oldestItemAgeMs, whoCanSee }
//   @/lib/review/similar     similarApprovedDiff(db, ws, { stepId }) -> null | { approvedStepId, parts: { op: "same" | "add" | "del", text }[] }
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, ROOT, T0, ownerCtx, seedReviews, setBody, e8Fixture, editedPositions } from "../support/extras";
import { seedDeck } from "../support/queue";
import { TIPS, NEEDS_YOU_ORDER } from "@/lib/tips/library";
import { topNeedsYouType, pickTip } from "@/lib/tips/pick";
import { todayTip, setTipsEnabled } from "@/lib/tips/today";
import { likelyEditSpans } from "@/lib/review/highlights";
import { reviewEstimate } from "@/lib/review/estimate";
import { listRejected } from "@/lib/review/rejected";
import { reviewHealth } from "@/lib/review/health";
import { similarApprovedDiff } from "@/lib/review/similar";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** The tip rows of docs/content/TIPS.md, read independently of the generated library. */
function docTips() {
  const md = readFileSync(path.join(ROOT, "docs", "content", "TIPS.md"), "utf8");
  return md
    .split("\n")
    .filter((l) => l.startsWith("| TIP-"))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .map(([id, type, text, sourceLabel, url, date, tier]) => ({ id, type, text, sourceLabel, url, date, tier }));
}

describe("BP-24 tip of the day (F-S1-14, D573)", () => {
  it("the library is TIPS.md, and every tip is structurally valid: https source, date, tier T1-T3, at most 25 words", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "CI checks structure only (the app and CI never fetch the sources): https URL, date, tier T1–T3, ≤25 words, ≥30 tips per type, a 90-day simulation with no repeat"
    const doc = docTips();
    expect(TIPS.map((t) => t.id)).toEqual(doc.map((t) => t.id));
    for (const t of TIPS) {
      const d = doc.find((x) => x.id === t.id)!;
      expect({ type: t.type, text: t.text, url: t.url, tier: t.tier }, t.id).toEqual({ type: d.type, text: d.text, url: d.url, tier: d.tier });
      expect(t.url, t.id).toMatch(/^https:\/\/[^\s]+$/);
      expect(t.date, t.id).toMatch(/^\d{4}(-\d{2}(-\d{2})?)?( \(read\))?$/);
      expect(["T1", "T2", "T3"], t.id).toContain(t.tier);
      expect(t.text.split(/\s+/).length, t.id).toBeLessThanOrEqual(25);
      expect(t.sourceLabel.length, t.id).toBeGreaterThan(0);
    }
    for (const type of NEEDS_YOU_ORDER) expect(TIPS.filter((t) => t.type === type && !t.hidden).length, type).toBeGreaterThanOrEqual(30);
  });

  it("today's tip matches the most urgent Needs-you cell", () => {
    // @spec: docs/design/SCREENS_SPEC.md "**Needs you** is a strip of 4 cells, numbered in urgency order."
    expect(NEEDS_YOU_ORDER).toEqual(["replies", "linkedin", "next24h", "approve"]);
    expect(topNeedsYouType({ replies: 0, linkedin: 3, next24h: 1, approve: 9 })).toBe("linkedin");
    expect(topNeedsYouType({ replies: 1, linkedin: 3, next24h: 1, approve: 9 })).toBe("replies");
    expect(topNeedsYouType({ replies: 0, linkedin: 0, next24h: 0, approve: 0 })).toBeNull();
    for (const type of NEEDS_YOU_ORDER) expect(pickTip({ type, shown: [], nowMs: T0 })!.type).toBe(type);
  });

  it("90 days per type: no tip repeats within 30 days, and a hidden tip never shows", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given each Needs-you type Then today's tip matches it, has a structurally valid dated source, and doesn't repeat within 30 days; Given a tip marked `hidden` Then it never shows; the off switch works (F-S1-14)"
    for (const type of NEEDS_YOU_ORDER) {
      const hiddenId = TIPS.find((t) => t.type === type)!.id;
      const tips = TIPS.map((t) => (t.id === hiddenId ? { ...t, hidden: true } : t));
      const shown: Array<{ id: string; atMs: number }> = [];
      for (let day = 0; day < 90; day++) {
        const nowMs = T0 + day * DAY;
        const t = pickTip({ type, shown, nowMs, tips })!;
        expect(t, `${type} day ${day}`).not.toBeNull();
        expect(t.id).not.toBe(hiddenId);
        const recent = shown.filter((s) => s.atMs > nowMs - 30 * DAY).map((s) => s.id);
        expect(recent, `${type} day ${day}`).not.toContain(t.id);
        shown.push({ id: t.id, atMs: nowMs });
      }
    }
  });

  it("the off switch hides the tip", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "| TIP.source / TIP.off | Tip source chip / \"Turn off tips\" | Owner | Tip shown | Opens source or turns tips off | Source opens or tip hidden | Preference saved | – |"
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 2);
    expect(await todayTip(db, ws, { nowMs: T0 })).not.toBeNull();
    expect((await setTipsEnabled(db, ownerCtx(ws), { enabled: false, idempotencyId: "tips-off" })).ok).toBe(true);
    expect(await todayTip(db, ws, { nowMs: T0 })).toBeNull();
    expect(await todayTip(db, ws, { nowMs: T0 + DAY })).toBeNull();
  });

  it("tips:check is a hand-run script; CI never fetches a source", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "\"resolves\" is checked by a hand-run `pnpm tips:check` (online, run before release and weekly)"
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["tips:check"]).toBeTruthy();
    expect(readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8")).not.toMatch(/tips:check/);
  });
});

describe("BP-24 likely-edit highlights (F-S3-05, D574)", () => {
  it("on the E8 fixture set (test-fixture, not founder labels), at least 60% of edited characters fall inside highlights", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given the EVALS edit set Then ≥60% of founder edits fall inside highlighted spans (F-S3-05)"
    const fx = e8Fixture();
    expect(fx.label_source).toBe("test-fixture");
    let inside = 0;
    let total = 0;
    for (const c of fx.cases) {
      const spans = likelyEditSpans(c.draft);
      for (const s of spans) {
        expect(s.start).toBeGreaterThanOrEqual(0);
        expect(s.end).toBeLessThanOrEqual(c.draft.length);
        expect(s.end).toBeGreaterThan(s.start);
      }
      for (const p of editedPositions(c.draft, c.edited)) {
        total++;
        if (spans.some((s) => p >= s.start && p < s.end)) inside++;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(inside / total).toBeGreaterThanOrEqual(0.6);
  });

  it("highlights are not the whole draft, and very short drafts don't break", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "highlights on very short drafts"
    for (const c of e8Fixture().cases) {
      const covered = likelyEditSpans(c.draft).reduce((a, s) => a + (s.end - s.start), 0);
      expect(covered / c.draft.length, c.id).toBeLessThan(0.5);
    }
    for (const t of ["", "Hi", "Hi Dana,", "42", "   "]) expect(() => likelyEditSpans(t)).not.toThrow();
    expect(likelyEditSpans("Hi Dana, 40 people?").map((s) => s.kind).sort()).toEqual(["name", "number"]);
  });
});

describe("BP-24 review helpers", () => {
  it("today ~N min comes from the founder's own recent time per review", () => {
    // @spec: docs/design/FEATURES.md "Progress bar \"12 of 20 reviewed\"; \"today ~12 min\" estimate Should"
    expect(reviewEstimate({ pending: 12, recentSeconds: [60, 60, 60] })).toEqual({ minutes: 12, label: "today ~12 min" });
    expect(reviewEstimate({ pending: 0, recentSeconds: [60] }).minutes).toBe(0);
    expect(reviewEstimate({ pending: 5, recentSeconds: [] }).label).toMatch(/^today ~\d+ min$/);
  });

  it("rejects are never deleted and can be filtered by reason", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given a rejected draft Then it is never deleted and can be filtered by reason (F-S3-12)"
    db = await openMemoryDb();
    const { ws } = await seedReviews(db, [
      { verdict: "skip", reason: "wrong_fit" },
      { verdict: "skip", reason: "bad_timing" },
      { verdict: "skip", reason: "wrong_fit" },
      { verdict: "approve" },
    ]);
    expect(await listRejected(db, ws, {})).toHaveLength(3);
    expect((await listRejected(db, ws, { reason: "wrong_fit" })).map((r) => r.reason)).toEqual(["wrong_fit", "wrong_fit"]);
    expect(await listRejected(db, ws, { reason: "already_talking" })).toEqual([]);
    await expect(db.raw.query("delete from review_actions where verdict = 'skip'")).rejects.toThrow();
    expect(await listRejected(db, ws, {})).toHaveLength(3);
  });

  it("the review-health panel shows accept/edit/reject %, time per review and oldest item, says who can see it, and only they can", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given the review-health panel Then it states who can see it and only they can (F-S3-13b)"
    db = await openMemoryDb();
    const { ws } = await seedReviews(db, [
      ...Array.from({ length: 5 }, () => ({ verdict: "approve" as const, seconds: 20 })),
      ...Array.from({ length: 3 }, () => ({ verdict: "edit" as const, seconds: 50 })),
      ...Array.from({ length: 2 }, () => ({ verdict: "skip" as const, reason: "other", seconds: 10 })),
    ]);
    const p = await reviewHealth(db, ws, { viewerRole: "owner", viewerIsSubject: true });
    expect(p).toMatchObject({ acceptPct: 50, editPct: 30, rejectPct: 20 });
    expect(p!.secondsPerReview).toBeCloseTo((5 * 20 + 3 * 50 + 2 * 10) / 10, 6);
    expect(typeof p!.oldestItemAgeMs).toBe("number");
    expect(p!.whoCanSee).toMatch(/only you and the Owner/i);
    expect(await reviewHealth(db, ws, { viewerRole: "member", viewerIsSubject: false })).toBeNull();
    expect(await reviewHealth(db, ws, { viewerRole: "viewer", viewerIsSubject: false })).toBeNull();
  });

  it("a draft with a similar approved draft gets a diff; one without a match gets none", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given a draft with a similar approved draft Then the diff is shown (F-S3-16)"
    db = await openMemoryDb();
    const { ws, ids } = await seedDeck(db, 3);
    await setBody(db, ws, ids[0].stepId, "Hi Dana, saw Brightwell grew support to 40 people. Teams that size lose 12 hours a week to onboarding tickets. Worth a chat?");
    await db.query("update sequences set status = 'approved' where id = $1", [ids[0].sequenceId]);
    await setBody(db, ws, ids[1].stepId, "Hi Marcus, saw Tallyhoo grew support to 45 people. Teams that size lose 12 hours a week to onboarding tickets. Worth a chat?");
    await setBody(db, ws, ids[2].stepId, "Quarterly board deck attached; revenue and churn figures are on slide four, please review before Thursday.");
    const d = await similarApprovedDiff(db, ws, { stepId: ids[1].stepId });
    expect(d).not.toBeNull();
    expect(d!.approvedStepId).toBe(ids[0].stepId);
    expect(d!.parts.filter((x) => x.op === "add").map((x) => x.text).join(" ")).toMatch(/Marcus|Tallyhoo|45/);
    expect(d!.parts.filter((x) => x.op === "del").map((x) => x.text).join(" ")).toMatch(/Dana|Brightwell|40/);
    expect(await similarApprovedDiff(db, ws, { stepId: ids[2].stepId })).toBeNull();
  });
});
