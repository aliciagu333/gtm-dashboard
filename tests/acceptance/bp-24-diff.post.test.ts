// BP-24 Tier 2, runs once BP-07 is on main (tests/ci-exclusions.json needsProvider): the diff
// against the most similar approved draft (F-S3-16); no match means no diff.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { similarApprovedDiff } from "@/lib/review/similar";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function draft(d: Db, ws: string, body: string, status: string): Promise<string> {
  const acc = await d.query<{ id: string }>(
    "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Acme') returning id",
    [ws, `a${Math.random().toString(36).slice(2, 8)}.example`],
  );
  const seq = await d.query<{ id: string }>(
    "insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, $3) returning id",
    [ws, acc.rows[0].id, status],
  );
  const step = await d.query<{ id: string }>(
    "insert into sequence_steps (workspace_id, sequence_id, step_no, day_offset, channel, idempotency_key) values ($1, $2, 1, 0, 'email', $3) returning id",
    [ws, seq.rows[0].id, `step-${seq.rows[0].id}`], // BP-07's schema needs a key (fixture only, D579)
  );
  await d.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'hello', $3, 'agent')", [ws, step.rows[0].id, body]);
  return step.rows[0].id;
}

describe("BP-24 similar approved draft diff", () => {
  it("shows the diff when a similar approved draft exists, and none otherwise", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the diff shows when a similar approved draft exists"
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const approved = await draft(db, ws, "Hi Dana, saw Brightwell grew support to 40 people. Teams that size lose 12 hours a week. Worth a chat?", "approved");
    const near = await draft(db, ws, "Hi Marcus, saw Tallyhoo grew support to 45 people. Teams that size lose 12 hours a week. Worth a chat?", "ready");
    const far = await draft(db, ws, "Quarterly board deck attached; revenue and churn figures are on slide four.", "ready");
    const d = await similarApprovedDiff(db, ws, { stepId: near });
    expect(d?.approvedStepId).toBe(approved);
    expect(d!.parts.filter((x) => x.op === "add").map((x) => x.text).join(" ")).toMatch(/Marcus.*Tallyhoo.*45/);
    expect(await similarApprovedDiff(db, ws, { stepId: far })).toBeNull();
  });
});
