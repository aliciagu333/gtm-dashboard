// BP-24 Tier 2, runs once BP-08 is on main (tests/ci-exclusions.json needsProvider): the Rejected
// view (F-S3-12) and the review-health panel (F-S3-13b) over BP-08's review_actions.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { listRejected, reviewHealth } from "@/lib/review/history";

const T0 = Date.parse("2026-12-21T15:00:00Z");
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function seed(d: Db, rows: { verdict: string; reason?: string; seconds?: number }[]) {
  const ws = (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  for (const r of rows)
    await d.query(
      "insert into review_actions (workspace_id, subject_id, subject_version, verdict, reason_code, seconds, created_at) values ($1, gen_random_uuid(), 1, $2, $3, $4, to_timestamp($5 / 1000.0))",
      [ws, r.verdict, r.reason ?? null, r.seconds ?? 30, T0 - 3_600_000],
    );
  return ws;
}

describe("BP-24 Rejected view and review health", () => {
  it("rejected drafts filter by reason and are never deleted by the view", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Rejected drafts are never deleted and filter by reason"
    db = await openMemoryDb();
    const ws = await seed(db, [
      { verdict: "skip", reason: "wrong_fit" },
      { verdict: "skip", reason: "bad_timing" },
      { verdict: "skip", reason: "wrong_fit" },
      { verdict: "approve" },
    ]);
    expect(await listRejected(db, ws, {})).toHaveLength(3);
    expect((await listRejected(db, ws, { reason: "wrong_fit" })).map((r) => r.reason)).toEqual(["wrong_fit", "wrong_fit"]);
    expect(await listRejected(db, ws, { reason: "already_talking" })).toEqual([]);
    expect(await listRejected(db, ws, {})).toHaveLength(3);
  });

  it("the health panel shows accept/edit/reject %, time per review, says who can see it, and only they can", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the health panel states who can see it"
    db = await openMemoryDb();
    const ws = await seed(db, [
      ...Array.from({ length: 5 }, () => ({ verdict: "approve", seconds: 20 })),
      ...Array.from({ length: 3 }, () => ({ verdict: "edit", seconds: 50 })),
      ...Array.from({ length: 2 }, () => ({ verdict: "skip", reason: "other", seconds: 10 })),
    ]);
    const p = await reviewHealth(db, ws, { viewerRole: "owner", viewerIsSubject: true, nowMs: T0 });
    expect(p).toMatchObject({ acceptPct: 50, editPct: 30, rejectPct: 20, reviews: 10 });
    expect(p!.secondsPerReview).toBeCloseTo(27, 6);
    expect(p!.whoCanSee).toMatch(/only you and the Owner/i);
    expect(await reviewHealth(db, ws, { viewerRole: "member", viewerIsSubject: false, nowMs: T0 })).toBeNull();
  });
});
