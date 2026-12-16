// DB-35 (BP-09): approval is bound to the content hash; two tabs approving at once make one row;
// edited content fails the hash check ("hash mismatch").
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { approvalStillValid } from "@/lib/approval/hash";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-35 one approval, bound to the content", () => {
  it("two tabs at once: exactly one approval row", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await Promise.all([1, 2].map(() => approveSequence(db!, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })));
    expect(await count(db, "select * from approvals")).toBe(1);
  });

  it("after the recipient's address changes the stored approval no longer matches", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(await approvalStillValid(db, s.sequenceId)).toEqual({ ok: true });
    await db.query("update people set email = 'dana.reyes@brightwell.example.com' where id = $1", [s.personId]);
    const v = await approvalStillValid(db, s.sequenceId);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(["APPROVAL_HASH_MISMATCH", "APPROVAL_VOIDED"]).toContain(v.code);
  });
});
