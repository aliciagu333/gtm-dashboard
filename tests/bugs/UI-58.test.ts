// UI-58 (BP-09): the worker filters bulk eligibility; "select all" can never include replies,
// hidden rows or ungated accounts. 10 selected incl. 2 replies: 8 approved, 2 rejected and named.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedEligible, seedSequence, seedFit, count } from "../support/approval";
import { openBulkSummary, confirmBulk } from "@/lib/approval/bulk";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-58 selection never includes ineligible rows", () => {
  it("8 accounts + 2 replies selected: 8 approved, the 2 replies rejected and named", async () => {
    db = await openMemoryDb();
    const accs = [];
    for (let i = 0; i < 8; i++) accs.push(await seedEligible(db, { domain: `u58-${i}.example.com` }));
    const ws = accs[0].ws;
    const replies = [];
    // D413: each reply comes from an account outside the selection, so BP-07's reply stop (GC-C1) does not
    // cancel a selected account's steps; the replies are still selected and must be rejected and named.
    const repliers = [await seedSequence(db, { domain: "u58-reply0.example.com" }), await seedSequence(db, { domain: "u58-reply1.example.com" })];
    for (let i = 0; i < 2; i++) {
      replies.push(
        (
          await db.query<{ id: string }>(
            "insert into replies (workspace_id, account_id, person_id, gmail_message_id, thread_id, from_address, received_at, is_auto_reply) values ($1, $2, $3, $4, $5, $6, now(), false) returning id",
            [ws, repliers[i].accountId, repliers[i].personId, `u58-g${i}`, `u58-t${i}`, `dana@u58-${i}.example.com`],
          )
        ).rows[0].id,
      );
    }
    const items = [...accs.map((a) => ({ kind: "sequence" as const, id: a.sequenceId })), ...replies.map((id) => ({ kind: "reply" as const, id }))];
    const sum = await openBulkSummary(db, approverCtx(ws), { nowMs: T0, items });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible).toHaveLength(8);
    expect(sum.data!.excluded).toHaveLength(2);
    const r = await confirmBulk(db, approverCtx(ws), { batchId: sum.data!.batchId, nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.approved).toHaveLength(8);
    expect(r.data!.message).toMatch(/^8 approved/);
  });

  it("an ungated account (6 of 10) named in the selection is excluded by the worker, with the count", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "gated1.example.com" });
    const b = await seedEligible(db, { domain: "gated2.example.com" });
    const c = await seedSequence(db, { domain: "ungated.example.com" });
    await seedFit(db, c, { met: 6 });
    const items = [a, b, c].map((x) => ({ kind: "sequence" as const, id: x.sequenceId }));
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0, items });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible.map((e) => e.accountId).sort()).toEqual([a.accountId, b.accountId].sort());
    expect(sum.data!.excluded.map((e) => e.id)).toEqual([c.sequenceId]);
    await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    expect(await count(db, "select * from approvals where subject_id = $1", [c.sequenceId])).toBe(0);
  });
});
