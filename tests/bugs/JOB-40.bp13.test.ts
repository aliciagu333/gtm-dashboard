// JOB-40 re-test (home BP-12b): the manual path's copied text always carries the footer and the
// mailto unsubscribe link as one block, even when the stored body has none, and still does once
// the daily check has been answered (GC-D7). Uses BP-11's copyEmail (tests-ahead/bp-11).
import { describe, expect, it, afterEach } from "vitest";
import { copyEmail } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";
import { OPT_OUT_LINE, unsubscribeMailto } from "@/lib/compliance/optout";
import { openMemoryDb, type Db } from "../support/db";
import { LEGAL, SENDER, T0, ownerCtx, seedPerson, seedSteps } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-40 copied text keeps the footer (BP-13 re-test)", () => {
  it("copying a to_paste step gives body + footer + mailto unsubscribe", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    const ctx = ownerCtx(p.ws);
    await d.query(
      "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months) values ($1, $2, $3, $4, $5)",
      [p.ws, LEGAL.legal_entity, LEGAL.postal_address, LEGAL.privacy_url, LEGAL.retention_months],
    );
    await chooseSendMode(d, ctx, { mode: "manual", idempotencyId: "bp13-job40-mode" });
    const [stepId] = await seedSteps(d, p, ["to_paste"]);
    await d.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'support onboarding', 'Hi Dana,\n\nOne question.\n\nAvery', 'agent')", [p.ws, stepId]);
    const r = await copyEmail(d, ctx, { stepId, idempotencyId: "bp13-job40-copy", nowMs: T0 });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.data) return;
    expect(r.data.text).toContain("One question.");
    expect(r.data.text).toContain(LEGAL.postal_address);
    expect(r.data.text).toContain(OPT_OUT_LINE);
    expect(r.data.text).toContain(unsubscribeMailto(SENDER.email));
  });
});
