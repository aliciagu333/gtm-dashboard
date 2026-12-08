// JOB-40 (home BP-12b, also BP-13): text copied for a manual send always carries the footer,
// built by the same builder as Gmail sends.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { ownerCtx, idem, LEGAL } from "../support/outreach";
import { chooseSendMode } from "@/lib/setup/inbox";
import { copyEmail } from "@/lib/manual/actions";
import { OPT_OUT_LINE } from "@/lib/compliance/optout";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-40 copied text keeps the footer", () => {
  it("Copy email returns the body plus the legal footer and the opt-out line", async () => {
    w = await zoneWorld("America/Los_Angeles");
    const ctx = await ownerCtx(w.rig.db);
    await chooseSendMode(w.rig.db, ctx, { mode: "manual", idempotencyId: idem("m") });
    const r = await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("c"), nowMs: w.rig.clock.now });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.data) return;
    expect(r.data.text).toContain(OPT_OUT_LINE);
    expect(r.data.text).toContain(LEGAL.postalAddress);
    expect(r.data.text).toContain(LEGAL.legalEntity);
  });
});
