// DB-39 (BP-09): one PGlite connection means no 40001 isolation errors, but another tab can make a
// record version stale. A forced version conflict during bulk approve: the stale account is
// returned and named, never half-written; the others are approved.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedEligible } from "../support/approval";
import { openBulkSummary, confirmBulk } from "@/lib/approval/bulk";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-39 a version conflict in the middle of a batch", () => {
  it("the account whose sequence version moved is excluded and named; nothing is half-written", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "v1.example.com", steps: 3 });
    const b = await seedEligible(db, { domain: "v2.example.com", steps: 3 });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    await db.query("update sequences set version = version + 1 where id = $1", [b.sequenceId]);
    const r = await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.approved).toEqual([a.accountId]);
    expect(r.data!.excluded).toEqual([expect.objectContaining({ accountId: b.accountId, company: "v2.example.com", reason: "stale_version" })]);
    const st = await db.query<{ status: string }>("select distinct status from sequence_steps where sequence_id = $1", [b.sequenceId]);
    expect(st.rows).toEqual([{ status: "ready" }]);
  });
});
