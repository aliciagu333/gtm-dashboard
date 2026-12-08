// EM-43 (home BP-11): opt-out header expectations. Browser-first (GC-D6 §0, D118): the header is
// List-Unsubscribe with a mailto: (fixed subject "unsubscribe"); Gmail's one-click POST rule
// applies to ~5,000/day senders, so no List-Unsubscribe-Post is claimed. A visible body line
// "Reply STOP or click unsubscribe" with the mailto link is always present, and STOP replies are
// handled by code (EM-71).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity, ownerCtx, idem, T0, FOUNDER } from "../support/outreach";
import { copyEmail } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";
import { listUnsubscribeHeader, optOutFooter, OPT_OUT_LINE, unsubscribeMailto } from "@/lib/compliance/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-43 mailto header and a visible body opt-out", () => {
  it("the header is a mailto with the fixed subject and is the only List-Unsubscribe value", () => {
    const h = listUnsubscribeHeader(FOUNDER);
    expect(h).toMatch(/^<mailto:[^>]+\?subject=unsubscribe>$/);
    expect(h).not.toMatch(/https?:/);
  });

  it("the visible footer line and link survive in the copied manual email", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await seedLegalIdentity(db, ctx.ws);
    await chooseSendMode(db, ctx, { mode: "manual", idempotencyId: idem("m") });
    const o = await seedOutreach(db, { approve: true, steps: [{ status: "to_paste" }] });
    const r = await copyEmail(db, ctx, { stepId: o.steps[0].id, idempotencyId: idem("c"), nowMs: T0 });
    expect(r.ok && r.data?.text).toContain(OPT_OUT_LINE);
    expect(r.ok && r.data?.text).toContain(unsubscribeMailto(FOUNDER));
    expect(optOutFooter(FOUNDER)).toContain(OPT_OUT_LINE);
  });
});
