// EM-51 (home BP-11): gmail.com (and googlemail.com) senders have no domain records to check:
// pre-flight shows N/A, never FAIL or PASS, and the Gmail path is not blocked for it.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ownerCtx, idem, T0 } from "../support/outreach";
import { dohFixture } from "../support/bp11";
import { evaluateDomain, recheckDomain, domainSendGate } from "@/lib/health/domain";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-51 free Gmail senders show N/A", () => {
  for (const from of ["alicia@gmail.com", "Alicia@GoogleMail.com"]) {
    it(`${from}: every DNS verdict is N/A and nothing is looked up`, async () => {
      const fx = dohFixture({});
      const v = await evaluateDomain({ fromAddress: from, doh: fx.transport, testMessage: null });
      expect([v.overall, v.spf.status, v.dkim.status, v.dmarc.status]).toEqual(["na", "na", "na", "na"]);
      expect(fx.calls).toEqual([]);
    });
  }

  it("a gmail.com sender is not blocked on the Gmail path by domain checks", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await recheckDomain(db, ctx, { fromAddress: "alicia@gmail.com", doh: dohFixture({}).transport, testMessage: null, nowMs: T0, idempotencyId: idem("r") });
    expect((await domainSendGate(db, { ws: ctx.ws, fromAddress: "alicia@gmail.com", mode: "gmail" })).ok).toBe(true);
  });
});
