// BP-12a reviewer gap (D455): on the manual path with no connected mailbox, "Mark sent" still
// passes the daily cap (GC-B2, JOB-41): every email counts, so #11 on day 1 is refused.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity, ownerCtx, idem, stepStatus, count, T0, type StepSeed } from "../support/outreach";
import { markSent } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-12a manual Mark sent with no mailbox still counts (GC-B2)", () => {
  it("day 1 with no mailbox: 10 Mark sent pass, #11 is refused with \"Today's limit reached, send tomorrow\"", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Manual \"Mark sent\" passes the same caps and suppression (JOB-41, JOB-42)"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await seedLegalIdentity(db, ctx.ws);
    expect((await chooseSendMode(db, ctx, { mode: "manual", idempotencyId: idem("mode") })).ok).toBe(true);
    const people = Array.from({ length: 11 }, (_, i) => ({ email: `p${i}@co${i}.example`, name: `Person ${i}` }));
    const ids: string[] = [];
    for (const [i, p] of people.entries()) {
      const steps: StepSeed[] = [{ status: "pasted" }];
      const o = await seedOutreach(db, { company: `Co ${i}`, domain: `co${i}.example`, people: [p], steps, approve: true });
      ids.push(o.steps[0].id);
    }
    expect(await count(db, "select count(*)::int as n from mailboxes")).toBe(0);
    for (const id of ids.slice(0, 10)) {
      expect((await markSent(db, ctx, { stepId: id, idempotencyId: idem("sent"), nowMs: T0 })).ok).toBe(true);
    }
    const r = await markSent(db, ctx, { stepId: ids[10], idempotencyId: idem("sent"), nowMs: T0 });
    expect(r).toMatchObject({ ok: false, message: "Today's limit reached, send tomorrow" });
    expect(await stepStatus(db, ids[10])).toBe("pasted");
  });
});
