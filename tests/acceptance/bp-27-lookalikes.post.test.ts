// BP-27 acceptance (tests-first, moved from bp-27-artifacts.test.ts, D606): lookalikes enter as
// universe accounts only after the estimate is confirmed, through BP-25's universe insert path
// (src/lib/research/universe.ts), which is not merged yet: this file is in tests/ci-exclusions.json
// needsProvider (provider BP-25). The test body is the tests-first one; only the domains changed:
// suppression hashes a domain as its registrable domain (BP-05a hash.ts, GC-D3), so suppressing
// blocked.example.com rightly suppresses every *.example.com candidate. Each candidate now has
// its own registrable domain, so the test checks what it meant to (D606).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, idem, setUpWorkspace, seedAccount, seedMeeting, seedKitRow, seedDeal, count, suppressDomain, tableDump, type KitKey } from "../support/kit-extras";
import { estimateLookalikes, confirmLookalikes } from "@/lib/kits/lookalikes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function kitAt(d: Db, stage: KitKey, domain = `${stage.replace("_", "")}.example.com`) {
  // Step 0 done: research batches need it (T row, D606).
  const ctx = await setUpWorkspace(d, { stage: "seed", step0: true });
  const accountId = await seedAccount(d, ctx.ws, domain, stage === "handoff" ? "won" : "opportunity");
  await seedDeal(d, ctx.ws, accountId, { stage: stage === "handoff" ? "won" : "evaluation", closedAtMs: stage === "handoff" ? T0 - DAY : null });
  const meetingId = await seedMeeting(d, ctx.ws, accountId);
  const kitId = await seedKitRow(d, ctx.ws, meetingId, stage);
  return { ctx, accountId, meetingId, kitId };
}

describe("lookalikes fed back to prospecting (F-S6-11, D604)", () => {
  const candidates = [
    { domain: "northwind.test", name: "Northwind" },
    { domain: "Northwind.test", name: "Northwind again" },
    { domain: "existing.test", name: "Existing" },
    { domain: "blocked.test", name: "Blocked" },
    { domain: "fabrikam.test", name: "Fabrikam" },
  ];

  // @spec: prompts/BP-27-kit-pipeline-extras.md "Given each artifact Then it is linked from its stage kit, the consent script shows its source and date, and lookalikes enter as universe accounts only after the estimate is confirmed (F-S6-11)."
  it("the estimate writes no account; confirming adds universe accounts (deduped, suppressed skipped) and queues research", async () => {
    db = await openMemoryDb();
    const k = await kitAt(db, "handoff");
    await seedAccount(db, k.ctx.ws, "existing.test", "watch");
    await suppressDomain(db, k.ctx.ws, "blocked.test");
    const before = await tableDump(db, "accounts");
    const est = await estimateLookalikes(db, k.ctx, { kitId: k.kitId, candidates, nowMs: T0 });
    expect(est.ok).toBe(true);
    if (!est.ok) return;
    const e = est.data!;
    expect(e.accounts).toBe(2);
    expect(e.usd).toBeGreaterThan(0);
    expect(e.skipped).toEqual(expect.arrayContaining([
      expect.objectContaining({ domain: "existing.test" }),
      expect.objectContaining({ domain: "blocked.test", reason: "suppressed" }),
    ]));
    expect(await tableDump(db, "accounts")).toBe(before);

    const c = await confirmLookalikes(db, k.ctx, { estimateId: e.estimateId, idempotencyId: idem("look"), nowMs: T0 });
    expect(c.ok).toBe(true);
    const added = (await db.query<{ domain_norm: string; status: string }>(
      "select domain_norm, status from accounts where domain_norm in ('northwind.test', 'fabrikam.test') order by domain_norm",
    )).rows;
    expect(added).toEqual([{ domain_norm: "fabrikam.test", status: "universe" }, { domain_norm: "northwind.test", status: "universe" }]);
    expect(await count(db, "select 1 from accounts where domain_norm = 'blocked.test'")).toBe(0);
    expect(await count(db, "select 1 from accounts where domain_norm = 'existing.test'")).toBe(1);
    expect(await count(db, "select 1 from jobs where kind like 'research%'")).toBeGreaterThanOrEqual(1);
    // Confirming the same estimate again adds nothing (dedupe by domain; UI-91).
    await confirmLookalikes(db, k.ctx, { estimateId: e.estimateId, idempotencyId: idem("look"), nowMs: T0 });
    expect(await count(db, "select 1 from accounts where status = 'universe'")).toBe(2);
  });

});
