// EM-67 re-test for BP-11 (home BP-13): region-specific legal content. A Canadian recipient's
// copied email carries the sender's name, postal address, a contact and the unsubscribe link; an
// EU or UK recipient's carries the notice naming where their details came from; a US recipient's
// carries no notice.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity, ownerCtx, idem, T0, LEGAL, FOUNDER, type Region } from "../support/outreach";
import { seedClaim } from "../support/bp11";
import { copyEmail } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";
import { recordCaslProof, regionNotice } from "@/lib/compliance/region";
import { unsubscribeMailto } from "@/lib/compliance/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function copied(region: Region): Promise<string> {
  db = await openMemoryDb();
  const ctx = await ownerCtx(db);
  await seedLegalIdentity(db, ctx.ws);
  await chooseSendMode(db, ctx, { mode: "manual", idempotencyId: idem("m") });
  const o = await seedOutreach(db, { approve: true, people: [{ region }], steps: [{ status: "to_paste" }] });
  if (region === "ca") await recordCaslProof(db, ctx, { personId: o.people[0].id, claimId: await seedClaim(db, ctx.ws), idempotencyId: idem("casl") });
  const r = await copyEmail(db, ctx, { stepId: o.steps[0].id, idempotencyId: idem("c"), nowMs: T0 });
  if (!r.ok || !r.data) throw new Error(JSON.stringify(r));
  return r.data.text;
}

describe("EM-67 region-specific legal content", () => {
  it("Canada: name, postal address, contact and unsubscribe link", async () => {
    const t = await copied("ca");
    expect(t).toContain(LEGAL.legalEntity);
    expect(t).toContain(LEGAL.postalAddress);
    expect(t).toContain(FOUNDER);
    expect(t).toContain(unsubscribeMailto(FOUNDER));
  });

  it("EU and UK: the notice names the data source; US: no notice", async () => {
    const eu = regionNotice("eu");
    expect(eu).toMatch(/public|source|where we found/i);
    expect(await copied("eu")).toContain(eu!);
    await db?.close();
    expect(await copied("uk")).toContain(regionNotice("uk")!);
    await db?.close();
    expect(regionNotice("us")).toBeNull();
    const us = await copied("us");
    expect(us).not.toContain(eu!);
  });
});
