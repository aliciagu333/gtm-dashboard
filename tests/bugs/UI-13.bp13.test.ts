// UI-13 re-test (home BP-01b): a suppressed recipient is an expected refusal, returned (not thrown)
// with code `suppressed` and the plain message "Recipient opted out".
import { describe, expect, it, afterEach } from "vitest";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps
import { createSuppressor } from "@/lib/suppression/suppress";
import { openMemoryDb, type Db } from "../support/db";
import { T0, seedReadyToSend } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-13 suppressed is returned with a plain reason (BP-13 re-test)", () => {
  it("canSend resolves { ok: false, code: 'suppressed', reason: 'Recipient opted out' }", async () => {
    const d = (db = await openMemoryDb());
    const s = await seedReadyToSend(d);
    await createSuppressor(d).suppress(s.ws, { email: s.email }, "reply_opt_out");
    await d.query("set session_replication_role = replica");
    await d.query("update sequence_steps set status = 'scheduled' where id = $1", [s.stepId]);
    await d.query("set session_replication_role = origin");
    await expect(canSend(d, { stepId: s.stepId, nowMs: T0 })).resolves.toMatchObject({ ok: false, code: "suppressed", reason: "Recipient opted out" });
  });
});
